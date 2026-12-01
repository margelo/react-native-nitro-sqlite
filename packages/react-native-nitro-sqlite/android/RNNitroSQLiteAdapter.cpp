#include "HybridNitroSQLite.hpp"
#include "RNNitroSQLiteOnLoad.hpp"
#include <fbjni/fbjni.h>
#include <mutex>

namespace {
facebook::jni::alias_ref<facebook::jni::JClass> getSQLiteDirectoriesClass() {
  static const auto directories = facebook::jni::findClassStatic("com/margelo/rnnitrosqlite/SQLiteDirectories");
  return directories;
}
} // namespace

namespace margelo::nitro::rnnitrosqlite {

HybridNitroSQLite::HybridNitroSQLite() : HybridObject(TAG) {
  // SQLite caches SQLITE_TMPDIR on first use. Multiple roots and JS reloads share it.
  static std::once_flag configureDirectories;
  std::call_once(configureDirectories, [] {
    facebook::jni::ThreadScope threadScope;
    auto directories = getSQLiteDirectoriesClass();
    auto configure = directories->getStaticMethod<jstring()>("configure");
    docPath = configure(directories)->toStdString();
  });
}

void HybridNitroSQLite::loadHybridMethods() {
  HybridNitroSQLiteSpec::loadHybridMethods();
  registerHybrids(
      this, [](Prototype& prototype) { prototype.registerHybridGetter("databaseDirectory", &HybridNitroSQLite::getDatabaseDirectory); });
}

} // namespace margelo::nitro::rnnitrosqlite

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, [] {
    // Resolve the app class with the library's class loader before any native thread creates a root.
    getSQLiteDirectoriesClass();
    margelo::nitro::rnnitrosqlite::registerAllNatives();
  });
}
