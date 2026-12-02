#include "SQLiteVecRegisterVectorExtensions.hpp"

#include "sqlite3.h"
#include <mutex>

#include "sqlite-vec/sqlite-vec.h"

namespace margelo::nitrosqlitevec {

void registerVectorExtensions() {
  static std::once_flag onceFlag;
  std::call_once(onceFlag, []() { sqlite3_auto_extension(reinterpret_cast<void (*)(void)>(sqlite3_vec_init)); });
}

} // namespace margelo::nitrosqlitevec

namespace margelo::rnnitrosqlitevec {

void registerVectorExtensions() {
  nitrosqlitevec::registerVectorExtensions();
}

} // namespace margelo::rnnitrosqlitevec
