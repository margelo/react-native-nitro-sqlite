#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteDatabaseMigration.hpp"
#include "SQLiteException.hpp"
#include "SQLiteLogs.hpp"
#include "SQLiteOperationCancellation.hpp"
#include <algorithm>
#include <array>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <exception>
#include <filesystem>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <unordered_map>
#include <vector>

#ifdef ANDROID
#include <fbjni/fbjni.h>
#endif

namespace margelo::nitro::nitrosqlite {

namespace fs = std::filesystem;

namespace {

  constexpr const char* kIndependentPrefix = "nitro-sqlite:";

  // File migration and deletion must account for handles owned by other runtimes.
  // Weak references observe those handles without extending their lifetime.
  struct ProcessConnections {
    std::recursive_mutex lifecycleMutex;
    std::vector<std::weak_ptr<SQLiteConnection>> connections;
    unsigned long long nextConnectionId = 0;
  };

  ProcessConnections& processConnections() {
    static ProcessConnections state;
    return state;
  }

  int authorizeStatement(void* context, int action, const char*, const char* detail, const char*, const char*) {
    const auto& connection = *static_cast<SQLiteConnection*>(context);
    if (!connection.isCancellableRead) {
      return connection.readOnly && action == SQLITE_ATTACH ? SQLITE_DENY : SQLITE_OK;
    }
    switch (action) {
      case SQLITE_SELECT:
      case SQLITE_READ:
      case SQLITE_RECURSIVE:
        return SQLITE_OK;
      case SQLITE_FUNCTION:
        return detail != nullptr && sqlite3_stricmp(detail, "load_extension") == 0 ? SQLITE_DENY : SQLITE_OK;
      default:
        return SQLITE_DENY;
    }
  }

  struct IndependentId {
    fs::path physicalPath;
    bool readOnly;
  };

  std::optional<IndependentId> parseIndependentId(const std::string& key) {
    if (key.empty() || key.front() != '\0' || key.compare(1, std::char_traits<char>::length(kIndependentPrefix), kIndependentPrefix) != 0) {
      return std::nullopt;
    }
    const auto separator = key.find('\0', 1);
    if (separator == std::string::npos || separator + 2 >= key.size()) {
      return std::nullopt;
    }
    const char mode = key[separator + 1];
    if (mode != 'r' && mode != 'w') {
      return std::nullopt;
    }
    return IndependentId{fs::path(key.substr(separator + 2)), mode == 'r'};
  }

  std::string connectionLabel(const std::string& key) {
    const auto independent = parseIndependentId(key);
    if (independent) {
      return independent->physicalPath.string();
    }
    return key.find('\0') == std::string::npos ? key : "invalid connection ID";
  }

  template <typename Predicate>
  bool anyDatabasePath(sqlite3* database, Predicate&& predicate) {
    sqlite3_stmt* rawStatement = nullptr;
    const int prepared = sqlite3_prepare_v2(database, "PRAGMA database_list", -1, &rawStatement, nullptr);
    std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> statement(rawStatement, sqlite3_finalize);
    if (prepared != SQLITE_OK) {
      throw SQLiteException::SqlExecution(sqlite3_errmsg(database));
    }
    int result;
    while ((result = sqlite3_step(statement.get())) == SQLITE_ROW) {
      const auto* rawPath = reinterpret_cast<const char*>(sqlite3_column_text(statement.get(), 2));
      if (rawPath != nullptr && rawPath[0] != '\0' && predicate(fs::path(rawPath))) {
        return true;
      }
    }
    if (result != SQLITE_DONE) {
      throw SQLiteException::SqlExecution(sqlite3_errmsg(database));
    }
    return false;
  }

  bool sameFile(const fs::path& first, const fs::path& second) {
    std::error_code error;
    if (fs::equivalent(first, second, error) && !error) {
      return true;
    }
    return canonicalDatabasePath(first) == canonicalDatabasePath(second);
  }

  void validateEncryptionKey(const std::optional<std::string>& encryptionKey) {
    if (!encryptionKey) {
      return;
    }
#ifdef SQLITE_ENABLE_SEE
    if (encryptionKey->empty()) {
      throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeDecrypted, "Encryption key must not be empty");
    }
    if (encryptionKey->find('\0') != std::string::npos) {
      throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeDecrypted, "Encryption key must not contain a NUL byte");
    }
#else
    throw SQLiteException(SQLiteExceptionType::EncryptionNotEnabled, "SQLite Encryption Extension is not enabled in this build");
#endif
  }

  void rejectPlaintextDatabase(const fs::path& path, const std::optional<std::string>& encryptionKey) {
#ifdef SQLITE_ENABLE_SEE
    if (!encryptionKey) {
      return;
    }
    std::ifstream file(path, std::ios::binary);
    std::array<char, 16> header{};
    if (file.read(header.data(), header.size()) && std::memcmp(header.data(), "SQLite format 3", header.size()) == 0) {
      throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeDecrypted,
                            "Existing database is unencrypted; migrate it before opening with an encryption key");
    }
#else
    (void)path;
    (void)encryptionKey;
#endif
  }

  void applyEncryptionKey(sqlite3* database, const std::optional<std::string>& encryptionKey) {
    if (!encryptionKey) {
      return;
    }
#ifdef SQLITE_ENABLE_SEE
    const int keyResult = sqlite3_key_v2(database, "main", encryptionKey->c_str(), -1);
    if (keyResult != SQLITE_OK) {
      throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeDecrypted, sqlite3_errmsg(database));
    }

    // SEE checks the key when SQLite first reads the file, not when the key is set.
    sqlite3_stmt* rawStatement = nullptr;
    const int prepared = sqlite3_prepare_v2(database, "SELECT count(*) FROM sqlite_schema", -1, &rawStatement, nullptr);
    std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> statement(rawStatement, sqlite3_finalize);
    if (prepared != SQLITE_OK || sqlite3_step(statement.get()) != SQLITE_ROW) {
      throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeDecrypted, sqlite3_errmsg(database));
    }
#else
    (void)database;
#endif
  }

} // namespace

// The thread owns this state, so it outlives a worker destroyed by its own last operation.
struct SerialWorker::State {
  explicit State(std::string workerName) : name(std::move(workerName)) {}

  const std::string name;
  std::mutex mutex;
  std::condition_variable condition;
  struct Job {
    std::function<void()> operation;
    std::shared_ptr<SQLiteOperationCancellation> cancellation;
    std::function<void()> onCancelled;
  };
  std::deque<Job> operations;
  bool stopping = false;
};

SerialWorker::SerialWorker(std::string name) : _state(std::make_shared<State>(std::move(name))) {
  _thread = std::thread([state = _state] {
#ifdef ANDROID
    // Settling a promise posts to the JS thread through JNI, which attaches and detaches an
    // unattached thread on every call. Stay attached for the thread's lifetime instead.
    facebook::jni::ThreadScope jniScope;
#endif
    while (true) {
      State::Job job;
      {
        std::unique_lock lock(state->mutex);
        state->condition.wait(lock, [&] { return state->stopping || !state->operations.empty(); });
        if (state->operations.empty()) {
          return;
        }
        job = std::move(state->operations.front());
        state->operations.pop_front();
      }
      try {
        if (job.cancellation && job.cancellation->isCancelled()) {
          job.onCancelled();
        } else {
          job.operation();
        }
      } catch (const std::exception& error) {
        LOGE("Async operation on database %s failed while settling its promise: %s", state->name.c_str(), error.what());
      } catch (...) {
        LOGE("Async operation on database %s failed while settling its promise", state->name.c_str());
      }
    }
  });
}

SerialWorker::~SerialWorker() {
  {
    std::lock_guard lock(_state->mutex);
    _state->stopping = true;
  }
  _state->condition.notify_one();
  if (_thread.get_id() == std::this_thread::get_id()) {
    _thread.detach();
  } else {
    _thread.join();
  }
}

void SerialWorker::enqueue(std::function<void()> operation) {
  {
    std::lock_guard lock(_state->mutex);
    _state->operations.push_back({std::move(operation), nullptr, nullptr});
  }
  _state->condition.notify_one();
}

void SerialWorker::enqueue(std::function<void()> operation, const std::shared_ptr<SQLiteOperationCancellation>& cancellation,
                           std::function<void()> onCancelled) {
  onCancelled = [name = _state->name, settle = std::move(onCancelled)] {
    try {
      settle();
    } catch (const std::exception& error) {
      LOGE("Cancelled operation on database %s failed while settling its promise: %s", name.c_str(), error.what());
    } catch (...) {
      LOGE("Cancelled operation on database %s failed while settling its promise", name.c_str());
    }
  };
  const auto remove = [weakState = std::weak_ptr(_state), token = cancellation.get()] {
    const auto state = weakState.lock();
    if (!state) {
      return;
    }
    State::Job cancelled;
    {
      std::lock_guard lock(state->mutex);
      const auto job = std::find_if(state->operations.begin(), state->operations.end(),
                                    [token](const auto& candidate) { return candidate.cancellation.get() == token; });
      if (job == state->operations.end()) {
        return;
      }
      cancelled = std::move(*job);
      state->operations.erase(job);
    }
    cancelled.onCancelled();
  };

  {
    std::lock_guard lock(_state->mutex);
    if (cancellation->submit(remove)) {
      _state->operations.push_back({std::move(operation), cancellation, std::move(onCancelled)});
      _state->condition.notify_one();
      return;
    }
  }
  onCancelled();
}

namespace {

  // SQLite calls this for each changed row while the stepping thread holds the connection's mutex.
  void recordChange(void* context, int operation, const char* database, const char* table, sqlite3_int64 rowId) {
    auto* connection = static_cast<SQLiteConnection*>(context);
    const auto generation = connection->changeHandlerGeneration.load(std::memory_order_relaxed);
    if (generation == 0) {
      return;
    }
    if (connection->pendingChangesGeneration != generation) {
      connection->pendingChanges.clear();
      connection->pendingChangesGeneration = generation;
    }
    try {
      connection->pendingChanges.push_back({operation, database, table, rowId});
    } catch (...) {
      // An exception must not unwind through SQLite. The change is lost.
      LOGE("Could not record a change to table %s", table);
    }
  }

  // Also runs while the stepping thread holds the connection's mutex.
  void discardChanges(void* context) {
    static_cast<SQLiteConnection*>(context)->pendingChanges.clear();
  }

} // namespace

SQLiteConnection::SQLiteConnection(std::string connectionName, fs::path path, bool isReadOnly, sqlite3* handle)
    : name(std::move(connectionName)), physicalPath(canonicalDatabasePath(path)), readOnly(isReadOnly), database(handle) {
  // Replacing an authorizer expires every statement, so install it only once.
  sqlite3_set_authorizer(database, authorizeStatement, this);
  // Installed once, before any other thread can use the handle. They only record while a handler is set.
  sqlite3_update_hook(database, recordChange, this);
  sqlite3_rollback_hook(database, discardChanges, this);
}

SQLiteConnection::~SQLiteConnection() {
  close();
}

void SQLiteConnection::requireActiveTransaction() const {
  if (database == nullptr) {
    throw SQLiteException::DatabaseNotOpen(name);
  }
  if (sqlite3_get_autocommit(database) != 0) {
    throw SQLiteException::SqlExecution("Cannot execute query because SQLite ended the transaction");
  }
}

void SQLiteConnection::enqueueAsync(std::function<void()>&& operation) {
  worker().enqueue(std::move(operation));
}

void SQLiteConnection::enqueueAsync(std::function<void()>&& operation, const std::shared_ptr<SQLiteOperationCancellation>& cancellation,
                                    std::function<void()> onCancelled) {
  worker().enqueue(std::move(operation), cancellation, std::move(onCancelled));
}

SerialWorker& SQLiteConnection::worker() {
  std::lock_guard lock(asyncWorkerMutex);
  if (!asyncWorker) {
    asyncWorker = std::make_unique<SerialWorker>(name);
  }
  return *asyncWorker;
}

void SQLiteConnection::setChangeHandler(std::optional<SQLiteChangeHandler> handler) {
  std::lock_guard lock(changeHandlerMutex);
  changeHandler = std::move(handler);
  changeHandlerGeneration.store(changeHandler ? ++lastChangeHandlerGeneration : 0, std::memory_order_relaxed);
}

void SQLiteConnection::deliverCommittedChanges() noexcept {
  if (pendingChanges.empty()) {
    return;
  }
  if (pendingChangesGeneration != changeHandlerGeneration.load(std::memory_order_relaxed)) {
    pendingChanges.clear();
    return;
  }
  // close() clears pendingChanges, so a closed handle never reaches sqlite3_get_autocommit.
  if (sqlite3_get_autocommit(database) == 0) {
    return;
  }
  auto changes = std::move(pendingChanges);
  pendingChanges.clear();

  try {
    std::lock_guard lock(changeHandlerMutex);
    // Nitro posts the call to the JS thread, so the handler never runs inside this SQL execution.
    if (changeHandler && pendingChangesGeneration == changeHandlerGeneration.load(std::memory_order_relaxed)) {
      (*changeHandler)(std::move(changes));
    }
  } catch (const std::exception& error) {
    LOGE("Could not report changes on database %s: %s", name.c_str(), error.what());
  } catch (...) {
    LOGE("Could not report changes on database %s", name.c_str());
  }
}

void SQLiteConnection::close() noexcept {
  std::lock_guard lock(mutex);
  setChangeHandler(std::nullopt);
  pendingChanges.clear();
  if (database == nullptr) {
    return;
  }
  statementCache.clear();
  sqlite3_close_v2(database);
  database = nullptr;
}

SQLiteChangeScope::SQLiteChangeScope(SQLiteConnection& connection) noexcept
    : _connection(connection), _recordedChanges(connection.pendingChanges.size()), _recordedGeneration(connection.pendingChangesGeneration),
      _uncaughtExceptions(std::uncaught_exceptions()) {}

SQLiteChangeScope::~SQLiteChangeScope() {
  auto& changes = _connection.pendingChanges;
  const bool failed = std::uncaught_exceptions() > _uncaughtExceptions;
  const size_t changesBeforeExecution = _recordedGeneration == _connection.pendingChangesGeneration ? _recordedChanges : 0;
  if (failed && changes.size() > changesBeforeExecution) {
    changes.resize(changesBeforeExecution);
  }
  _connection.deliverCommittedChanges();
}

DatabaseConnections::DatabaseConnections() : lifecycleMutex(processConnections().lifecycleMutex) {}

DatabaseConnections::~DatabaseConnections() {
  closeAll();
}

void DatabaseConnections::open(const std::string& key, const fs::path& path, bool readOnly,
                               const std::optional<std::string>& encryptionKey) {
  std::lock_guard lock(lifecycleMutex);
  validateDatabaseName(key);
  if (connections.contains(key)) {
    throw SQLiteException::DatabaseAlreadyOpen(key);
  }
  openKey(key, path, readOnly, encryptionKey);
}

std::string DatabaseConnections::openIndependent(const fs::path& path, bool readOnly, const std::optional<std::string>& encryptionKey) {
  std::lock_guard lock(lifecycleMutex);
  if (path.string().find('\0') != std::string::npos) {
    throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened, "Database path contains a NUL byte");
  }
  if (sqlite3_threadsafe() == 0) {
    throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened, "Independent connections require a thread-safe SQLite build");
  }
  // NUL cannot occur in a filesystem name. The ID cannot collide with a legacy database key.
  const auto physicalPath = canonicalDatabasePath(path);
  const std::string key = std::string(1, '\0') + kIndependentPrefix + std::to_string(++processConnections().nextConnectionId) +
                          std::string(1, '\0') + (readOnly ? "r" : "w") + physicalPath.string();
  openKey(key, path, readOnly, encryptionKey);
  return key;
}

void DatabaseConnections::openKey(const std::string& key, const fs::path& path, bool readOnly,
                                  const std::optional<std::string>& encryptionKey) {
  if (path.string().find('\0') != std::string::npos) {
    throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened, "Database path contains a NUL byte");
  }
  validateEncryptionKey(encryptionKey);
  const auto physicalPath = canonicalDatabasePath(path);
  rejectPlaintextDatabase(physicalPath, encryptionKey);
  // Every use of the handle and its statements holds SQLiteConnection::mutex, so SQLite's own
  // per-call connection mutex would only add a lock and unlock to each API call.
  const int flags = (readOnly ? SQLITE_OPEN_READONLY : SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE) | SQLITE_OPEN_NOMUTEX;
  sqlite3* rawDatabase = nullptr;
  const int result = sqlite3_open_v2(physicalPath.string().c_str(), &rawDatabase, flags, nullptr);
  std::unique_ptr<sqlite3, decltype(&sqlite3_close_v2)> database(rawDatabase, sqlite3_close_v2);
  if (result != SQLITE_OK) {
    const std::string message = rawDatabase == nullptr ? sqlite3_errstr(result) : sqlite3_errmsg(rawDatabase);
    throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened, message);
  }
  applyEncryptionKey(database.get(), encryptionKey);
  auto connection = std::make_shared<SQLiteConnection>(connectionLabel(key), physicalPath, readOnly, database.get());
  database.release();
  auto& liveConnections = processConnections().connections;
  std::erase_if(liveConnections, [](const auto& weak) { return weak.expired(); });
  liveConnections.emplace_back(connection);
  connections.emplace(key, std::move(connection));
}

void DatabaseConnections::close(const std::string& key) {
  std::lock_guard lock(lifecycleMutex);
  const auto found = connections.find(key);
  if (found == connections.end()) {
    throw SQLiteException::DatabaseNotOpen(connectionLabel(key));
  }
  auto connection = std::move(found->second);
  connections.erase(found);
  connection->close();
}

void DatabaseConnections::closeAll() {
  std::lock_guard lock(lifecycleMutex);
  for (auto& [key, connection] : connections) {
    connection->close();
  }
  connections.clear();
}

SQLiteConnectionPtr DatabaseConnections::get(const std::string& key) {
  std::lock_guard lock(lifecycleMutex);
  const auto found = connections.find(key);
  if (found == connections.end()) {
    throw SQLiteException::DatabaseNotOpen(connectionLabel(key));
  }
  return found->second;
}

bool DatabaseConnections::isOpen(const std::string& key) {
  std::lock_guard lock(lifecycleMutex);
  return connections.contains(key);
}

std::optional<fs::path> DatabaseConnections::physicalPathForKey(const std::string& key) {
  std::lock_guard lock(lifecycleMutex);
  const auto live = connections.find(key);
  if (live != connections.end()) {
    return live->second->physicalPath;
  }
  const auto independent = parseIndependentId(key);
  return independent ? std::optional<fs::path>(independent->physicalPath) : std::nullopt;
}

std::optional<fs::path> DatabaseConnections::findLivePath(const fs::path& first, const fs::path& second) {
  std::optional<fs::path> found;
  withConnectionsLocked([&]() {
    for (const auto& weak : processConnections().connections) {
      const auto connection = weak.lock();
      if (!connection || connection->database == nullptr) {
        continue;
      }
      anyDatabasePath(connection->database, [&](const fs::path& candidate) {
        if (sameFile(candidate, first)) {
          found = first;
          return true;
        }
        if (sameFile(candidate, second)) {
          found = second;
          return true;
        }
        return false;
      });
      if (found) {
        return;
      }
    }
  });
  return found;
}

void DatabaseConnections::withConnectionsLocked(const std::function<void()>& action) {
  std::lock_guard lifecycleLock(lifecycleMutex);
  std::vector<SQLiteConnectionPtr> liveConnections;
  std::vector<std::unique_lock<std::recursive_mutex>> locks;
  for (const auto& weak : processConnections().connections) {
    if (auto connection = weak.lock()) {
      liveConnections.push_back(std::move(connection));
    }
  }
  locks.reserve(liveConnections.size());
  for (const auto& connection : liveConnections) {
    locks.emplace_back(connection->mutex);
  }
  action();
}

void DatabaseConnections::drop(const std::string& dbName, const fs::path& path, const std::optional<std::string>& connectionId,
                               const std::optional<fs::path>& otherPath) {
  std::lock_guard lifecycleLock(lifecycleMutex);
  validateDatabaseName(dbName);
  const auto target = canonicalDatabasePath(path);
  if (!fs::exists(target)) {
    throw SQLiteException::DatabaseFileNotFound(target.string());
  }
  const auto key = connectionId.value_or(dbName);
  const auto live = connections.find(key);
  const auto independent = connectionId ? parseIndependentId(*connectionId) : std::nullopt;
  if (connectionId && !independent) {
    throw SQLiteException::DatabaseNotOpen(connectionLabel(key));
  }
  if (independent && (!sameFile(independent->physicalPath, target) || independent->readOnly)) {
    throw SQLiteException(SQLiteExceptionType::SqlExecutionError, independent->readOnly ? "A read-only connection cannot delete a database"
                                                                                        : "Connection targets a different database file");
  }
  if (live != connections.end()) {
    if (!sameFile(live->second->physicalPath, target)) {
      throw SQLiteException(SQLiteExceptionType::SqlExecutionError, "Connection targets a different database file");
    }
    if (live->second->readOnly) {
      throw SQLiteException(SQLiteExceptionType::SqlExecutionError, "A read-only connection cannot delete a database");
    }
  }

  const SQLiteConnectionPtr connectionToClose = live == connections.end() ? nullptr : live->second;
  withConnectionsLocked([&]() {
    if (isPathInUse(target, connectionToClose) || (otherPath && isPathInUse(*otherPath, connectionToClose))) {
      throw SQLiteException(SQLiteExceptionType::SqlExecutionError, "Database is in use by another connection");
    }
    if (!fs::exists(target)) {
      throw SQLiteException::DatabaseFileNotFound(target.string());
    }
    if (connectionToClose) {
      close(key);
    }
    if (!removeDatabaseFiles(target.filename().string(), target.parent_path())) {
      throw SQLiteException(SQLiteExceptionType::SqlExecutionError, "Could not remove database files");
    }
    if (otherPath) {
      removeDatabaseFiles(otherPath->filename().string(), otherPath->parent_path());
    }
  });
}

bool DatabaseConnections::isPathInUse(const fs::path& path, const SQLiteConnectionPtr& excludedConnection) const {
  for (const auto& weak : processConnections().connections) {
    const auto connection = weak.lock();
    if (!connection || connection == excludedConnection) {
      continue;
    }
    if (connection->database == nullptr) {
      continue;
    }
    if (anyDatabasePath(connection->database, [&](const fs::path& candidate) { return sameFile(candidate, path); })) {
      return true;
    }
  }
  return false;
}

void validateDatabaseName(const std::string& dbName) {
  if (dbName.find('\0') != std::string::npos) {
    throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened, "Database name contains a NUL byte");
  }
}

fs::path canonicalDatabasePath(const fs::path& path) {
  std::error_code error;
  auto canonical = fs::weakly_canonical(path, error);
  if (!error) {
    return canonical;
  }
  return fs::absolute(path).lexically_normal();
}

} // namespace margelo::nitro::nitrosqlite
