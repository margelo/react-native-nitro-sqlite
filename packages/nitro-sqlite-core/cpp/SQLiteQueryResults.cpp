#include "SQLiteQueryResults.hpp"
#include "SQLiteException.hpp"
#include "SQLiteJSON.hpp"
#include "sqlite/sqlite3.h"
#include <algorithm>
#include <string_view>
#include <unordered_set>

namespace margelo::nitro::nitrosqlite {

namespace {
  // Parsing JSON has a fixed cost per batch, so batches up to this many cells convert faster through direct JSI calls.
  constexpr size_t kNativeCellLimit = 32;
  constexpr size_t kCompactBlockRows = 256;

  std::string_view readText(sqlite3_stmt* statement, int columnIndex);
  ArrayBuffer readBlob(sqlite3_stmt* statement, int columnIndex);
} // namespace

SQLiteQueryResults::SQLiteQueryResults() : data(std::make_shared<const SQLiteQueryResultData>()) {}

SQLiteQueryResults::SQLiteQueryResults(SQLiteQueryResultData result)
    : data(std::make_shared<const SQLiteQueryResultData>(std::move(result))) {}

SQLiteQueryResultBuilder::SQLiteQueryResultBuilder(std::vector<std::string> columnNames, SQLiteExecutionMode mode)
    : _columnNames(std::move(columnNames)), _mode(mode) {}

void SQLiteQueryResultBuilder::appendRow(sqlite3_stmt* statement) {
  const bool fitsNativeBatch = (_rowCount + 1) * _columnNames.size() <= kNativeCellLimit;
  if (!_json && fitsNativeBatch) {
    appendNativeRow(statement);
  } else if (_mode == SQLiteExecutionMode::Synchronous) {
    appendCompactRow(statement);
  } else if (_json || startJSON()) {
    appendJSONRow(statement);
  } else {
    appendNativeRow(statement);
  }
}

SQLiteQueryResults SQLiteQueryResultBuilder::takeRows(bool isFinalBatch) {
  if (!_compactBlocks.empty()) {
    return SQLiteQueryResults(SQLiteCompactQueryResults{isFinalBatch ? std::move(_columnNames) : _columnNames,
                                                        std::exchange(_compactBlocks, {}), std::exchange(_rowCount, 0)});
  }

  _rowCount = 0;
  if (!_json) {
    return SQLiteQueryResults(
        SQLiteNativeQueryResults{isFinalBatch ? std::move(_columnNames) : _columnNames, std::exchange(_nativeRows, {})});
  }

  auto& json = _json->json.stringRepresentation;
  json.push_back(']');
  // Later batches of a streamed result are about as large, so reserve their JSON instead of regrowing it.
  _jsonCapacity = json.size();
  SQLiteQueryResults result(std::move(*_json));
  _json.reset();
  return result;
}

// Switch the current batch to JSON, encoding the rows it has kept natively so far.
bool SQLiteQueryResultBuilder::startJSON() {
  if (_hasMalformedColumnName)
    return false;
  if (_keys.empty()) {
    _keys.reserve(_columnNames.size());
    for (const auto& name : _columnNames) {
      std::string key;
      if (!appendJSONString(key, name)) {
        // Keep JSI's column-name conversion when a database contains malformed UTF-8 names.
        _hasMalformedColumnName = true;
        _keys.clear();
        return false;
      }
      key.push_back(':');
      _keys.push_back(std::move(key));
    }
    _isLastColumnWithName.resize(_columnNames.size());
    std::unordered_set<std::string_view> laterNames;
    for (size_t columnIndex = _columnNames.size(); columnIndex-- > 0;)
      _isLastColumnWithName[columnIndex] = laterNames.insert(_columnNames[columnIndex]).second;
  }

  auto& json = _json.emplace().json.stringRepresentation;
  json.reserve(_jsonCapacity);
  json = "[";
  for (size_t rowIndex = 0; rowIndex < _nativeRows.size(); rowIndex++) {
    json.append(rowIndex == 0 ? "{" : ",{");
    auto& row = _nativeRows[rowIndex];
    for (size_t columnIndex = 0; columnIndex < row.size(); columnIndex++) {
      if (columnIndex != 0)
        json.push_back(',');
      json.append(_keys[columnIndex]);
      appendBufferedValue(rowIndex, columnIndex, std::move(row[columnIndex]));
    }
    json.push_back('}');
  }
  _nativeRows.clear();
  return true;
}

void SQLiteQueryResultBuilder::appendNativeRow(sqlite3_stmt* statement) {
  SQLiteQueryResultRow row;
  row.reserve(_columnNames.size());
  for (size_t columnIndex = 0; columnIndex < _columnNames.size(); columnIndex++) {
    row.push_back(readSQLiteResultColumn(statement, static_cast<int>(columnIndex)));
  }
  _nativeRows.push_back(std::move(row));
  _rowCount++;
}

void SQLiteQueryResultBuilder::appendCompactRow(sqlite3_stmt* statement) {
  if (_compactBlocks.empty() || _rowCount % kCompactBlockRows == 0) {
    _compactBlocks.emplace_back();
  }
  auto& block = _compactBlocks.back();

  if (!_nativeRows.empty()) {
    for (auto& row : _nativeRows) {
      for (auto& value : row) {
        // The small native path has already copied these values out of the statement.
        if (auto* number = std::get_if<double>(&*value)) {
          block.cells.push_back(SQLiteResultCell::Number);
          block.numbers.push_back(*number);
        } else if (auto* text = std::get_if<std::string>(&*value)) {
          block.cells.push_back(SQLiteResultCell::Text);
          block.strings.push_back(std::move(*text));
        } else if (auto* blob = std::get_if<ArrayBuffer>(&*value)) {
          block.cells.push_back(SQLiteResultCell::Blob);
          block.blobs.push_back(std::move(*blob));
        } else {
          block.cells.push_back(SQLiteResultCell::Null);
        }
      }
    }
    _nativeRows.clear();
  }

  for (int index = 0; index < static_cast<int>(_columnNames.size()); index++) {
    switch (sqlite3_column_type(statement, index)) {
      case SQLITE_INTEGER:
      case SQLITE_FLOAT:
        block.cells.push_back(SQLiteResultCell::Number);
        block.numbers.push_back(sqlite3_column_double(statement, index));
        break;
      case SQLITE_TEXT:
        block.cells.push_back(SQLiteResultCell::Text);
        block.strings.emplace_back(readText(statement, index));
        break;
      case SQLITE_BLOB:
        block.cells.push_back(SQLiteResultCell::Blob);
        block.blobs.push_back(readBlob(statement, index));
        break;
      case SQLITE_NULL:
      default:
        block.cells.push_back(SQLiteResultCell::Null);
        break;
    }
  }
  _rowCount++;
}

void SQLiteQueryResultBuilder::appendJSONRow(sqlite3_stmt* statement) {
  auto& json = _json->json.stringRepresentation;
  json.append(_rowCount == 0 ? "{" : ",{");
  for (size_t columnIndex = 0; columnIndex < _columnNames.size(); columnIndex++) {
    if (columnIndex != 0)
      json.push_back(',');
    json.append(_keys[columnIndex]);
    const int index = static_cast<int>(columnIndex);
    switch (sqlite3_column_type(statement, index)) {
      case SQLITE_INTEGER:
        appendJSONInteger(json, sqlite3_column_int64(statement, index));
        break;
      case SQLITE_FLOAT: {
        const double value = sqlite3_column_double(statement, index);
        if (!appendJSONNumber(json, value))
          appendPatch(_rowCount, columnIndex, value);
        break;
      }
      case SQLITE_TEXT: {
        const auto text = readText(statement, index);
        const auto start = json.size();
        if (!appendJSONString(json, text)) {
          json.resize(start);
          appendPatch(_rowCount, columnIndex, std::string(text));
        }
        break;
      }
      case SQLITE_BLOB:
        appendPatch(_rowCount, columnIndex, readSQLiteResultColumn(statement, index));
        break;
      case SQLITE_NULL:
      default:
        json.append("null");
        break;
    }
  }
  json.push_back('}');
  _rowCount++;
}

// Encode a value from a row that was read natively before its batch switched to JSON.
void SQLiteQueryResultBuilder::appendBufferedValue(size_t rowIndex, size_t columnIndex, SQLiteValue value) {
  auto& json = _json->json.stringRepresentation;
  if (!value || std::holds_alternative<NullType>(*value)) {
    json.append("null");
    return;
  }
  const auto start = json.size();
  if (const auto* number = std::get_if<double>(&*value); number != nullptr && appendJSONNumber(json, *number))
    return;
  if (const auto* text = std::get_if<std::string>(&*value); text != nullptr && appendJSONString(json, *text))
    return;
  // BLOBs, non-finite numbers, and malformed UTF-8 keep their native values.
  json.resize(start);
  appendPatch(rowIndex, columnIndex, std::move(value));
}

void SQLiteQueryResultBuilder::appendPatch(size_t rowIndex, size_t columnIndex, SQLiteValue value) {
  _json->json.stringRepresentation.append("null");
  // A later column with the same alias wins, including over a BLOB or infinity.
  if (_isLastColumnWithName[columnIndex]) {
    _json->patches.push_back({rowIndex, _columnNames[columnIndex], std::move(value)});
  }
}

namespace {
  std::string_view readText(sqlite3_stmt* statement, int columnIndex) {
    const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(statement, columnIndex));
    if (text == nullptr)
      throw SQLiteException::SqlExecution(sqlite3_errmsg(sqlite3_db_handle(statement)));
    return {text, static_cast<size_t>(sqlite3_column_bytes(statement, columnIndex))};
  }

  ArrayBuffer readBlob(sqlite3_stmt* statement, int columnIndex) {
    const auto* bytes = static_cast<const uint8_t*>(sqlite3_column_blob(statement, columnIndex));
    const int size = sqlite3_column_bytes(statement, columnIndex);
    return size > 0 ? ArrayBuffer::copy(bytes, static_cast<size_t>(size)) : ArrayBuffer::allocate(0);
  }

} // namespace

SQLiteValue readSQLiteResultColumn(sqlite3_stmt* statement, int columnIndex) {
  switch (sqlite3_column_type(statement, columnIndex)) {
    case SQLITE_INTEGER:
    case SQLITE_FLOAT:
      return sqlite3_column_double(statement, columnIndex);
    case SQLITE_TEXT:
      return std::string(readText(statement, columnIndex));
    case SQLITE_BLOB:
      return readBlob(statement, columnIndex);
    case SQLITE_NULL:
    default:
      return NullType::null;
  }
}

} // namespace margelo::nitro::nitrosqlite

namespace margelo::nitro {

namespace {
  jsi::Array convertCompactResults(jsi::Runtime& runtime, const nitrosqlite::SQLiteCompactQueryResults& results) {
    using nitrosqlite::SQLiteResultCell;
    std::vector<jsi::PropNameID> names;
    names.reserve(results.columnNames.size());
    for (const auto& name : results.columnNames) {
      names.emplace_back(jsi::PropNameID::forUtf8(runtime, name));
    }

    jsi::Object probe(runtime);
    const bool hasInheritedName =
        std::any_of(names.begin(), names.end(), [&](const auto& name) { return probe.hasProperty(runtime, name); });
    const auto prototype = hasInheritedName ? probe.getPrototype(runtime) : jsi::Value::undefined();

    jsi::Array array(runtime, results.rowCount);
    size_t rowIndex = 0;
    for (const auto& block : results.blocks) {
      size_t cellIndex = 0;
      size_t numberIndex = 0;
      size_t stringIndex = 0;
      size_t blobIndex = 0;
      while (cellIndex < block.cells.size()) {
        // Assigning inherited names on an ordinary object could invoke a setter, including __proto__.
        auto row = hasInheritedName ? jsi::Object::create(runtime, jsi::Value::null()) : jsi::Object(runtime);
        for (const auto& name : names) {
          switch (block.cells[cellIndex++]) {
            case SQLiteResultCell::Null:
              row.setProperty(runtime, name, jsi::Value::null());
              break;
            case SQLiteResultCell::Number:
              row.setProperty(runtime, name, block.numbers[numberIndex++]);
              break;
            case SQLiteResultCell::Text:
              row.setProperty(runtime, name, JSIConverter<std::string>::toJSI(runtime, block.strings[stringIndex++]));
              break;
            case SQLiteResultCell::Blob:
              row.setProperty(runtime, name, JSIConverter<ArrayBuffer>::toJSI(runtime, block.blobs[blobIndex++]));
              break;
          }
        }
        if (hasInheritedName) {
          row.setPrototype(runtime, prototype);
        }
        array.setValueAtIndex(runtime, rowIndex++, std::move(row));
      }
    }
    return array;
  }
} // namespace

jsi::Value JSIConverter<nitrosqlite::SQLiteQueryResults>::toJSI(jsi::Runtime& runtime, const nitrosqlite::SQLiteQueryResults& results) {
  if (const auto* compact = std::get_if<nitrosqlite::SQLiteCompactQueryResults>(results.data.get())) {
    return convertCompactResults(runtime, *compact);
  }

  if (const auto* native = std::get_if<nitrosqlite::SQLiteNativeQueryResults>(results.data.get())) {
    if (native->rows.empty())
      return jsi::Array(runtime, 0);
    std::vector<jsi::PropNameID> names;
    names.reserve(native->columnNames.size());
    for (const auto& name : native->columnNames) {
      names.emplace_back(jsi::PropNameID::forUtf8(runtime, reinterpret_cast<const uint8_t*>(name.data()), name.size()));
    }
    // Assigning a name such as "__proto__" would reach an inherited setter instead of creating an own property like
    // JSON.parse does, so such rows are written without a prototype and get the ordinary one afterwards.
    jsi::Object firstRow(runtime);
    const bool hasInheritedName =
        std::any_of(names.begin(), names.end(), [&](const jsi::PropNameID& name) { return firstRow.hasProperty(runtime, name); });
    const auto objectPrototype = hasInheritedName ? firstRow.getPrototype(runtime) : jsi::Value::undefined();

    jsi::Array array(runtime, native->rows.size());
    for (size_t rowIndex = 0; rowIndex < native->rows.size(); rowIndex++) {
      auto object = hasInheritedName ? jsi::Object::create(runtime, jsi::Value::null())
                                     : (rowIndex == 0 ? std::move(firstRow) : jsi::Object(runtime));
      const auto& row = native->rows[rowIndex];
      for (size_t columnIndex = 0; columnIndex < names.size(); columnIndex++) {
        object.setProperty(runtime, names[columnIndex], JSIConverter<nitrosqlite::SQLiteValue>::toJSI(runtime, row[columnIndex]));
      }
      if (hasInheritedName)
        object.setPrototype(runtime, objectPrototype);
      array.setValueAtIndex(runtime, rowIndex, std::move(object));
    }
    return array;
  }

  const auto& data = std::get<nitrosqlite::SQLiteJSONQueryResults>(*results.data);
  auto converted = JSIConverter<AnyJSON>::toJSI(runtime, data.json);
  if (data.patches.empty())
    return converted;

  auto array = converted.getObject(runtime).getArray(runtime);
  for (const auto& patch : data.patches) {
    auto row = array.getValueAtIndex(runtime, patch.rowIndex).getObject(runtime);
    auto name = jsi::PropNameID::forUtf8(runtime, patch.columnName);
    row.setProperty(runtime, name, JSIConverter<nitrosqlite::SQLiteValue>::toJSI(runtime, patch.value));
  }
  return converted;
}

} // namespace margelo::nitro
