const fs = require('node:fs')
const path = require('node:path')

const [nitroDirectory, outputDirectory] = process.argv.slice(2)
const version = '1.0.0-alpha.nightly.138.g43e09c161101'
const installed = require(path.join(nitroDirectory, 'package.json')).version
if (installed !== version) {
  throw new Error(
    `Nitro SQLite on Windows requires react-native-nitro-modules ${version}. Found ${installed}.`,
  )
}

const sourceDirectory = path.join(nitroDirectory, 'cpp', 'core')
const includeDirectory = path.join(sourceDirectory, 'include')
for (const header of fs.readdirSync(includeDirectory, {
  recursive: true,
  withFileTypes: true,
})) {
  if (!header.isFile() || !header.name.endsWith('.hpp')) continue
  const source = path.join(header.parentPath, header.name)
  const relative = path.relative(includeDirectory, source)
  let contents = fs.readFileSync(source, 'utf8')
  if (header.name === 'JSIConverter+ArrayBuffer.hpp') {
    // RNW 0.85 lacks native-backed ArrayBuffers and JSI's later mutable-buffer API.
    contents = replaceExactly(
      contents,
      `    if (auto mutableBuffer = jsArrayBuffer.tryGetMutableBuffer(runtime)) {
      return ArrayBuffer(std::move(mutableBuffer));
    }

`,
      '',
    )
    const start = contents.indexOf("      // It's a native buffer!")
    const end = contents.indexOf('      return std::move(arrayBuffer);', start)
    if (start < 0 || end < 0)
      throw new Error('Nitro ArrayBuffer conversion changed')
    contents =
      contents.slice(0, start) +
      `      const size_t size = buffer.size();
      auto result = runtime.global().getPropertyAsFunction(runtime, "ArrayBuffer").callAsConstructor(runtime, static_cast<double>(size));
      auto object = result.asObject(runtime);
      if (!object.isArrayBuffer(runtime)) {
        throw jsi::JSError(runtime, "Expected an ArrayBuffer for the SQLite BLOB");
      }
      auto arrayBuffer = std::move(object).getArrayBuffer(runtime);
      if (arrayBuffer.size(runtime) != size) {
        throw jsi::JSError(runtime, "ArrayBuffer length does not match the SQLite BLOB");
      }
      if (size > 0) {
        std::memcpy(arrayBuffer.data(runtime), buffer.data(), size);
      }
      return result;` +
      contents.slice(end + '      return std::move(arrayBuffer);'.length)
    contents = contents.replace(
      '#include <cassert>',
      '#include <cassert>\n#include <cstring>',
    )
  }
  if (header.name === 'JSIConverter+Exception.hpp') {
    contents = replaceExactly(
      contents,
      'runtime.createError(jsi::String::createFromUtf8(runtime, e.what()))',
      'jsi::Value(runtime, jsi::JSError(runtime, e.what()).value())',
    )
    contents = replaceExactly(
      contents,
      'runtime.createError(jsi::String::createFromUtf8(runtime, "Unknown " + errorName + " error."))',
      'jsi::Value(runtime, jsi::JSError(runtime, "Unknown " + errorName + " error.").value())',
    )
  }
  if (header.name === 'JSIConverter+Tuple.hpp') {
    contents = replaceExactly(
      contents,
      'jsi::Array array(runtime, 0);',
      'jsi::Array array(runtime, sizeof...(Types));',
    )
    contents = replaceExactly(
      contents,
      `    // Append all items with a single push(...), which is much faster than setValueAtIndex(...) on a pre-sized array.
    array.push(runtime,
               {JSIConverter<std::remove_cvref_t<std::tuple_element_t<Is, std::tuple<Types...>>>>::toJSI(runtime, std::get<Is>(tuple))...});`,
      `    (array.setValueAtIndex(runtime, Is,
      JSIConverter<std::remove_cvref_t<std::tuple_element_t<Is, std::tuple<Types...>>>>::toJSI(runtime, std::get<Is>(tuple))), ...);`,
    )
  }
  if (header.name === 'JSIArrayHelpers.hpp') {
    const start = contents.indexOf('/** Convert each element')
    const end = contents.indexOf('/** Accept empty arrays')
    if (start < 0 || end <= start)
      throw new Error('Nitro array conversion changed')
    contents =
      contents.slice(0, start) +
      `/** Convert elements using the indexed array API available in RN Windows 0.85. */
template <typename Convert>
jsi::Array createJSIArray(jsi::Runtime& runtime, size_t size, Convert convert) {
  jsi::Array result(runtime, size);
  for (size_t index = 0; index < size; ++index) {
    result.setValueAtIndex(runtime, index, convert(index));
  }
  return result;
}

` +
      contents.slice(end)
  }
  writeIfChanged(path.join(outputDirectory, relative), contents)
}

let arrayBuffer = fs.readFileSync(
  path.join(sourceDirectory, 'src', 'ArrayBuffer.cpp'),
  'utf8',
)
arrayBuffer = replaceExactly(
  arrayBuffer,
  `  if (auto mutableBuffer = _jsReference->tryGetMutableBuffer(_runtime)) {
    // We can simply downcast
    return mutableBuffer;
  } else {`,
  '  {',
)
writeIfChanged(path.join(outputDirectory, 'ArrayBuffer.cpp'), arrayBuffer)

function replaceExactly(source, expected, replacement) {
  if (
    !source.includes(expected) ||
    source.indexOf(expected) !== source.lastIndexOf(expected)
  ) {
    throw new Error('Nitro ArrayBuffer compatibility source changed')
  }
  return source.replace(expected, replacement)
}

function writeIfChanged(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== contents) {
    fs.writeFileSync(file, contents)
  }
}
