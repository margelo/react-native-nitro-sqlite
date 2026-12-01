#pragma once

#include <NitroModules/HybridObject.hpp>

namespace margelo::nitro::rnnitrosqlite {

// Older JS bundles call init() after they create the database root.
class LegacySQLiteOnLoad final : public HybridObject {
public:
  LegacySQLiteOnLoad() : HybridObject("NitroSQLiteOnLoad") {}

private:
  void init() {}
  void loadHybridMethods() override {
    HybridObject::loadHybridMethods();
    registerHybrids(this, [](Prototype& prototype) { prototype.registerHybridMethod("init", &LegacySQLiteOnLoad::init); });
  }
};

} // namespace margelo::nitro::rnnitrosqlite
