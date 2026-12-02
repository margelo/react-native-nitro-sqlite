# The CLI discovers C++ sources. Add the bundled SQLite C translation unit explicitly.
target_sources(NitroSQLite PRIVATE "${CMAKE_CURRENT_LIST_DIR}/../cpp/sqlite/sqlite3.c")
target_include_directories(NitroSQLite PRIVATE
  "${CMAKE_CURRENT_LIST_DIR}/../cpp/sqlite"
  "${CMAKE_CURRENT_LIST_DIR}/../cpp/hybridObjects"
)
target_compile_features(NitroSQLite PUBLIC cxx_std_20)
target_compile_definitions(NitroSQLite PRIVATE SQLITE_THREADSAFE=1 SQLITE_ENABLE_RTREE=1 HAVE_FDATASYNC=1)
set_target_properties(NitroSQLite PROPERTIES POSITION_INDEPENDENT_CODE ON)
