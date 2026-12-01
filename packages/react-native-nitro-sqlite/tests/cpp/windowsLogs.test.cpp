#include "NitroSQLiteLogs.hpp"
#include <cstdlib>
#include <iostream>
#include <new>
#include <vector>

namespace {
bool failAllocations = false;
}

void* operator new(std::size_t size) {
  if (failAllocations)
    throw std::bad_alloc();
  if (void* memory = std::malloc(size == 0 ? 1 : size))
    return memory;
  throw std::bad_alloc();
}

void operator delete(void* memory) noexcept {
  std::free(memory);
}

static_assert(noexcept(margelo::nitro::rnnitrosqlite::detail::logWindows("Warning", "message")));

int wmain(int argc, wchar_t** argv) {
  if (argc > 1) {
    LOGW("Migration %s failed: %d", "caf\xC3\xA9", 42);
    LOGE("Async operation failed");
    failAllocations = true;
    LOGW("An allocation failure while reporting a SQLite error must not escape");
    failAllocations = false;
    return 0;
  }

  std::wstring command = L"\"" + std::wstring(argv[0]) + L"\" --emit";
  STARTUPINFOW startup{};
  startup.cb = sizeof(startup);
  PROCESS_INFORMATION process{};
  if (!CreateProcessW(nullptr, command.data(), nullptr, nullptr, FALSE, DEBUG_ONLY_THIS_PROCESS, nullptr, nullptr, &startup, &process)) {
    std::cerr << "Could not start the log producer: " << GetLastError() << '\n';
    return 1;
  }

  std::wstring messages;
  bool exited = false;
  bool failed = false;
  while (!exited) {
    DEBUG_EVENT event{};
    if (!WaitForDebugEventEx(&event, 10000)) {
      std::cerr << "Timed out waiting for debugger log output\n";
      failed = true;
      break;
    }
    DWORD status = DBG_CONTINUE;
    switch (event.dwDebugEventCode) {
      case CREATE_PROCESS_DEBUG_EVENT:
        if (event.u.CreateProcessInfo.hFile)
          CloseHandle(event.u.CreateProcessInfo.hFile);
        break;
      case LOAD_DLL_DEBUG_EVENT:
        if (event.u.LoadDll.hFile)
          CloseHandle(event.u.LoadDll.hFile);
        break;
      case OUTPUT_DEBUG_STRING_EVENT: {
        const auto& output = event.u.DebugString;
        if (output.fUnicode) {
          const SIZE_T byteLength = output.nDebugStringLength;
          if (byteLength % sizeof(wchar_t) != 0) {
            failed = true;
            break;
          }
          std::vector<wchar_t> text(byteLength / sizeof(wchar_t));
          SIZE_T bytesRead = 0;
          if (ReadProcessMemory(process.hProcess, output.lpDebugStringData, text.data(), byteLength, &bytesRead) &&
              bytesRead == byteLength) {
            messages.append(text.data(), bytesRead / sizeof(wchar_t));
          } else {
            failed = true;
          }
        }
        break;
      }
      case EXCEPTION_DEBUG_EVENT:
        if (event.u.Exception.ExceptionRecord.ExceptionCode != EXCEPTION_BREAKPOINT)
          status = DBG_EXCEPTION_NOT_HANDLED;
        break;
      case EXIT_PROCESS_DEBUG_EVENT:
        exited = true;
        failed = failed || event.u.ExitProcess.dwExitCode != 0;
        break;
    }
    ContinueDebugEvent(event.dwProcessId, event.dwThreadId, status);
  }
  if (!exited)
    TerminateProcess(process.hProcess, 1);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  const bool hasWarning = messages.find(L"react-native-nitro-sqlite [Warning]: Migration caf\u00e9 failed: 42\n") != std::wstring::npos;
  const bool hasError = messages.find(L"react-native-nitro-sqlite [Error]: Async operation failed\n") != std::wstring::npos;
  const bool hasAllocationFallback = messages.find(L"react-native-nitro-sqlite: Could not write log message.\n") != std::wstring::npos;
  if (failed || !hasWarning || !hasError || !hasAllocationFallback) {
    std::cerr << "Windows debugger output lost the warning, error, UTF-8 text, format arguments or allocation-failure fallback\n";
    return 1;
  }
  std::cout << "[PASS] Windows debugger receives formatted warnings and errors in Release builds\n";
  return 0;
}
