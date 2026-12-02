#include "HybridSQLiteVec.hpp"
#include "vendor/SQLiteVecRegisterVectorExtensions.hpp"

namespace margelo::nitro::nitrosqlitevec {

void HybridSQLiteVec::enable() {
  ::margelo::nitrosqlitevec::registerVectorExtensions();
}

} // namespace margelo::nitro::nitrosqlitevec
