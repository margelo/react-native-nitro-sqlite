# Compile the extension against the adapter's headers and its single SQLite engine.
get_filename_component(NITRO_SQLITE_VEC_MODULE_ROOT "${CMAKE_CURRENT_LIST_DIR}/.." ABSOLUTE)
target_sources(NitroSQLiteVec PRIVATE "${NITRO_SQLITE_VEC_MODULE_ROOT}/cpp/vendor/sqlite-vec/sqlite-vec.c")
target_include_directories(NitroSQLiteVec PRIVATE
  "${NITRO_SQLITE_VEC_MODULE_ROOT}/cpp/vendor/sqlite"
  "${NITRO_SQLITE_VEC_MODULE_ROOT}/cpp/vendor"
)
target_compile_definitions(NitroSQLiteVec PRIVATE SQLITE_CORE=1 SQLITE_VEC_STATIC=1)
target_compile_features(NitroSQLiteVec PUBLIC cxx_std_20)
target_link_libraries(NitroSQLiteVec NitroSQLite)
set_target_properties(NitroSQLiteVec PROPERTIES POSITION_INDEPENDENT_CODE ON)
