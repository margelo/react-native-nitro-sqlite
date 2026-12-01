#include "SQLiteLazyQueryRows.hpp"
#include <cmath>
#include <functional>

namespace margelo::nitro::nitrosqlite {

namespace {

  size_t stringAllocationSize(const std::string& value) {
    const auto* start = reinterpret_cast<const char*>(&value);
    const std::less<const char*> less;
    if (!less(value.data(), start) && less(value.data(), start + sizeof(value))) {
      return 0; // Short strings are already counted as part of their containing vector.
    }
    return value.capacity() + 1;
  }

  size_t rowAllocationSize(const SQLiteQueryResultRow& row) {
    size_t bytes = row.capacity() * sizeof(SQLiteValue);
    for (const auto& value : row) {
      if (!value)
        continue;
      if (const auto* text = std::get_if<std::string>(&*value)) {
        bytes += stringAllocationSize(*text);
      } else if (const auto* blob = std::get_if<std::shared_ptr<ArrayBuffer>>(&*value)) {
        bytes += (*blob)->size();
      }
    }
    return bytes;
  }

  void defineOwnProperty(jsi::Runtime& runtime, const jsi::Object& target, const char* name, jsi::Value value) {
    auto object = runtime.global().getPropertyAsObject(runtime, "Object");
    auto descriptor = object.getPropertyAsFunction(runtime, "create").call(runtime, jsi::Value::null()).asObject(runtime);
    descriptor.setProperty(runtime, "value", std::move(value));
    descriptor.setProperty(runtime, "enumerable", true);
    descriptor.setProperty(runtime, "writable", true);
    descriptor.setProperty(runtime, "configurable", true);
    object.getPropertyAsFunction(runtime, "defineProperty").call(runtime, target, jsi::String::createFromAscii(runtime, name), descriptor);
  }

  jsi::Value bindAccessor(jsi::Runtime& runtime, const jsi::Object& owner, const char* name, unsigned int arity,
                          jsi::HostFunctionType accessor) {
    auto function = jsi::Function::createFromHostFunction(runtime, jsi::PropNameID::forAscii(runtime, name), arity, std::move(accessor));
    return function.getPropertyAsFunction(runtime, "bind").callWithThis(runtime, function, owner);
  }

} // namespace

SQLiteLazyQueryRows::SQLiteLazyQueryRows(std::vector<std::string> columnNames, std::vector<SQLiteQueryResultRow> rows)
    : HybridObject("SQLiteLazyQueryRows"), _data{std::move(columnNames), std::move(rows)}, _rowCount(_data.rows.size()),
      _remainingRows(_rowCount), _retainedBytes(sizeof(*this) + _data.columnNames.capacity() * sizeof(std::string) +
                                                _data.rows.capacity() * sizeof(SQLiteQueryResultRow)) {
  if (_rowCount == 0) {
    std::vector<SQLiteQueryResultRow>{}.swap(_data.rows);
    std::vector<std::string>{}.swap(_data.columnNames);
    _retainedBytes = sizeof(*this);
    return;
  }
  for (const auto& name : _data.columnNames) {
    _retainedBytes += stringAllocationSize(name);
  }
  for (const auto& row : _data.rows) {
    _retainedBytes += rowAllocationSize(row);
  }
}

jsi::Object SQLiteLazyQueryRows::toRows(jsi::Runtime& runtime) {
  auto owner = toObject(runtime).asObject(runtime);
  auto object = runtime.global().getPropertyAsObject(runtime, "Object");
  auto hasOwnProperty = object.getPropertyAsObject(runtime, "prototype").getPropertyAsFunction(runtime, "hasOwnProperty");
  if (!hasOwnProperty.callWithThis(runtime, owner, jsi::String::createFromAscii(runtime, "cache")).getBool()) {
    auto cache = object.getPropertyAsFunction(runtime, "create").call(runtime, jsi::Value::null());
    defineOwnProperty(runtime, owner, "cache", std::move(cache));
  }

  // The bound functions keep the owner and its cache on the JS heap. Native code holds
  // no strong JS references, so even a cached row that references its result can be collected.
  jsi::Object result(runtime);
  defineOwnProperty(runtime, result, "length", jsi::Value(static_cast<double>(_rowCount)));
  defineOwnProperty(
      runtime, result, "item",
      bindAccessor(runtime, owner, "item", 1, [](jsi::Runtime& rt, const jsi::Value& receiver, const jsi::Value* args, size_t count) {
        auto state = receiver.asObject(rt);
        auto rows = std::dynamic_pointer_cast<SQLiteLazyQueryRows>(state.getNativeState(rt));
        if (!rows)
          throw jsi::JSError(rt, "Invalid SQLite lazy rows owner");
        return rows->item(rt, state, args, count);
      }));
  defineOwnProperty(runtime, result, "toArray",
                    bindAccessor(runtime, owner, "toArray", 0, [](jsi::Runtime& rt, const jsi::Value& receiver, const jsi::Value*, size_t) {
                      auto state = receiver.asObject(rt);
                      auto rows = std::dynamic_pointer_cast<SQLiteLazyQueryRows>(state.getNativeState(rt));
                      if (!rows)
                        throw jsi::JSError(rt, "Invalid SQLite lazy rows owner");
                      return rows->toArray(rt, state);
                    }));
  return result;
}

size_t SQLiteLazyQueryRows::getExternalMemorySize() noexcept {
  return _retainedBytes;
}

jsi::Value SQLiteLazyQueryRows::item(jsi::Runtime& runtime, const jsi::Object& owner, const jsi::Value* args, size_t count) {
  if (count == 0 || !args[0].isNumber())
    return jsi::Value::undefined();
  const double index = args[0].getNumber();
  if (!(index >= 0 && index < _rowCount && std::trunc(index) == index)) {
    return jsi::Value::undefined();
  }

  return materialize(runtime, owner, owner.getPropertyAsObject(runtime, "cache"), static_cast<size_t>(index));
}

jsi::Array SQLiteLazyQueryRows::toArray(jsi::Runtime& runtime, const jsi::Object& owner) {
  const auto cache = owner.getPropertyAsObject(runtime, "cache");
  const auto names = makeQueryColumnNames(runtime, _data.columnNames);
  jsi::Array array(runtime, _rowCount);
  for (size_t index = 0; index < _rowCount; index++) {
    array.setValueAtIndex(runtime, index, materialize(runtime, owner, cache, index, &names));
  }
  return array;
}

jsi::Value SQLiteLazyQueryRows::materialize(jsi::Runtime& runtime, const jsi::Object& owner, const jsi::Object& cache, size_t index,
                                            const std::vector<jsi::PropNameID>* names) {
  const auto key = jsi::PropNameID::forAscii(runtime, std::to_string(index));
  auto cached = cache.getProperty(runtime, key);
  if (!cached.isUndefined())
    return cached;

  std::vector<jsi::PropNameID> itemNames;
  if (names == nullptr) {
    itemNames = makeQueryColumnNames(runtime, _data.columnNames);
    names = &itemNames;
  }
  auto& slot = _data.rows[index];
  if (slot.empty()) {
    throw jsi::JSError(runtime, "Cannot access a SQLite row while it is being converted");
  }
  // A column setter on Object.prototype can call back into this accessor.
  SQLiteQueryResultRow nativeRow;
  nativeRow.swap(slot);
  jsi::Value row;
  try {
    row = convertQueryRow(runtime, *names, nativeRow);
    cache.setProperty(runtime, key, jsi::Value(runtime, row));
  } catch (...) {
    nativeRow.swap(slot);
    throw;
  }
  // Nitro now accounts for any BLOB buffers on their JS ArrayBuffers.
  _retainedBytes -= rowAllocationSize(nativeRow);
  SQLiteQueryResultRow{}.swap(nativeRow);
  if (--_remainingRows == 0) {
    _retainedBytes = sizeof(*this);
    std::vector<SQLiteQueryResultRow>{}.swap(_data.rows);
    std::vector<std::string>{}.swap(_data.columnNames);
  }
  owner.setExternalMemoryPressure(runtime, _retainedBytes);
  return row;
}

} // namespace margelo::nitro::nitrosqlite
