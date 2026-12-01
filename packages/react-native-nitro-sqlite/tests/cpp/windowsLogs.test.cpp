#include "NitroSQLiteLogs.hpp"
#include <iostream>
#include <vector>

int wmain(int argc, wchar_t** argv) {
  if (argc > 1) {
    LOGW("Migration %s failed: %d", "caf\xC3\xA9", 42);
    LOGE("Async operation failed");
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
        CloseHandle(event.u.CreateProcessInfo.hProcess);
        CloseHandle(event.u.CreateProcessInfo.hThread);
        break;
      case CREATE_THREAD_DEBUG_EVENT:
        CloseHandle(event.u.CreateThread.hThread);
        break;
      case LOAD_DLL_DEBUG_EVENT:
        if (event.u.LoadDll.hFile)
          CloseHandle(event.u.LoadDll.hFile);
        break;
      case OUTPUT_DEBUG_STRING_EVENT: {
        const auto& output = event.u.DebugString;
        if (output.fUnicode) {
          std::vector<wchar_t> text(output.nDebugStringLength);
          SIZE_T bytesRead = 0;
          if (ReadProcessMemory(process.hProcess, output.lpDebugStringData, text.data(), text.size() * sizeof(wchar_t), &bytesRead)) {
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
  if (failed || !hasWarning || !hasError) {
    std::cerr << "Windows debugger output lost the warning, error, UTF-8 text or format arguments\n";
    return 1;
  }
  std::cout << "[PASS] Windows debugger receives formatted warnings and errors in Release builds\n";
  return 0;
}
