#pragma once

#include <NitroSQLiteVec/HybridSQLiteVecSpec.hpp>

namespace margelo::nitro::nitrosqlitevec {

/** Registers the companion extension with the adapter's single SQLite engine. */
class HybridSQLiteVec final : public HybridSQLiteVecSpec {
public:
  HybridSQLiteVec() = default;
  /** Enable sqlite-vec for connections created after this call. */
  void enable() override;
};

} // namespace margelo::nitro::nitrosqlitevec
