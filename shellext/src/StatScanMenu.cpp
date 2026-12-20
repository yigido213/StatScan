// Kovan "StatScan ile tara" - Windows 11 ust duzey sag tik menusu (IExplorerCommand).
// Dosyayi CALISTIRMAZ ve OKUMAZ: yalniz secili dosya yollarini Kovan.exe'ye "--statscan-open" ile verir.
// Kovan.exe yolu HKCU\Software\Kovan\StatScanMenu\ExePath degerinden okunur (install.ps1 yazar).
#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shobjidl.h>
#include <shlwapi.h>
#include <new>
#include <string>
#include <vector>

// {7B1E4C2A-5D3F-4A8B-9C61-2E0F8A4D7B35}
static const CLSID CLSID_StatScanMenu = { 0x7b1e4c2a, 0x5d3f, 0x4a8b, { 0x9c, 0x61, 0x2e, 0x0f, 0x8a, 0x4d, 0x7b, 0x35 } };
static volatile LONG g_objects = 0, g_locks = 0;
static const wchar_t* kTitle = L"StatScan ile tara";
static const size_t kMaxItems = 20;

static std::wstring ExePath() {
  wchar_t buf[2048]; DWORD cb = sizeof(buf) - sizeof(wchar_t), type = 0;
  if (RegGetValueW(HKEY_CURRENT_USER, L"Software\\Kovan\\StatScanMenu", L"ExePath", RRF_RT_REG_SZ, &type, buf, &cb) != ERROR_SUCCESS) return L"";
  buf[cb / sizeof(wchar_t)] = 0; std::wstring p(buf);
  if (p.size() < 4 || p.find(L'"') != std::wstring::npos || p.compare(0, 2, L"\\\\") == 0) return L""; // ag/aygit yolu ve tirnak reddedilir
  if (!PathFileExistsW(p.c_str())) return L"";
  return p;
}

class StatScanCommand : public IExplorerCommand, public IObjectWithSite {
  LONG ref_ = 1; IUnknown* site_ = nullptr;
public:
  StatScanCommand() { InterlockedIncrement(&g_objects); }
  ~StatScanCommand() { if (site_) site_->Release(); InterlockedDecrement(&g_objects); }
  // IUnknown
  IFACEMETHODIMP QueryInterface(REFIID r, void** o) override {
    if (!o) return E_POINTER; *o = nullptr;
    if (r == IID_IUnknown || r == IID_IExplorerCommand) *o = static_cast<IExplorerCommand*>(this);
    else if (r == IID_IObjectWithSite) *o = static_cast<IObjectWithSite*>(this);
    else return E_NOINTERFACE;
    AddRef(); return S_OK;
  }
  IFACEMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&ref_); }
  IFACEMETHODIMP_(ULONG) Release() override { LONG n = InterlockedDecrement(&ref_); if (!n) delete this; return n; }
  // IObjectWithSite
  IFACEMETHODIMP SetSite(IUnknown* s) override { if (site_) site_->Release(); site_ = s; if (site_) site_->AddRef(); return S_OK; }
  IFACEMETHODIMP GetSite(REFIID r, void** o) override { if (!site_) { if (o) *o = nullptr; return E_FAIL; } return site_->QueryInterface(r, o); }
  // IExplorerCommand
  IFACEMETHODIMP GetTitle(IShellItemArray*, PWSTR* name) override { return SHStrDupW(kTitle, name); }
  IFACEMETHODIMP GetIcon(IShellItemArray*, PWSTR* icon) override {
    std::wstring e = ExePath(); if (e.empty()) { *icon = nullptr; return E_NOTIMPL; }
    return SHStrDupW((e + L",0").c_str(), icon);
  }
  IFACEMETHODIMP GetToolTip(IShellItemArray*, PWSTR* tip) override { *tip = nullptr; return E_NOTIMPL; }
  IFACEMETHODIMP GetCanonicalName(GUID* g) override { *g = GUID_NULL; return S_OK; }
  IFACEMETHODIMP GetState(IShellItemArray*, BOOL, EXPCMDSTATE* st) override { *st = ExePath().empty() ? ECS_HIDDEN : ECS_ENABLED; return S_OK; }
  IFACEMETHODIMP GetFlags(EXPCMDFLAGS* f) override { *f = ECF_DEFAULT; return S_OK; }
  IFACEMETHODIMP EnumSubCommands(IEnumExplorerCommand** e) override { *e = nullptr; return E_NOTIMPL; }
  IFACEMETHODIMP Invoke(IShellItemArray* items, IBindCtx*) override {
    if (!items) return S_OK;
    std::wstring exe = ExePath(); if (exe.empty()) return S_OK;
    DWORD n = 0; if (FAILED(items->GetCount(&n)) || !n) return S_OK;
    std::wstring cmd = L"\"" + exe + L"\"";
    for (DWORD i = 0; i < n && i < kMaxItems; i++) {
      IShellItem* it = nullptr; if (FAILED(items->GetItemAt(i, &it)) || !it) continue;
      PWSTR p = nullptr;
      if (SUCCEEDED(it->GetDisplayName(SIGDN_FILESYSPATH, &p)) && p) {
        std::wstring s(p);
        if (s.size() > 3 && s.size() < 2000 && s.find(L'"') == std::wstring::npos && s.compare(0, 2, L"\\\\") != 0) cmd += L" --statscan-open \"" + s + L"\"";
        CoTaskMemFree(p);
      }
      it->Release();
    }
    if (cmd.find(L"--statscan-open") == std::wstring::npos) return S_OK;
    STARTUPINFOW si = { sizeof(si) }; PROCESS_INFORMATION pi = {};
    std::vector<wchar_t> buf(cmd.begin(), cmd.end()); buf.push_back(0);
    if (CreateProcessW(exe.c_str(), buf.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) { CloseHandle(pi.hThread); CloseHandle(pi.hProcess); }
    return S_OK;
  }
};

class Factory : public IClassFactory {
  LONG ref_ = 1;
public:
  IFACEMETHODIMP QueryInterface(REFIID r, void** o) override { if (!o) return E_POINTER; if (r == IID_IUnknown || r == IID_IClassFactory) { *o = static_cast<IClassFactory*>(this); AddRef(); return S_OK; } *o = nullptr; return E_NOINTERFACE; }
  IFACEMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&ref_); }
  IFACEMETHODIMP_(ULONG) Release() override { LONG n = InterlockedDecrement(&ref_); if (!n) delete this; return n; }
  IFACEMETHODIMP CreateInstance(IUnknown* outer, REFIID r, void** o) override {
    if (outer) return CLASS_E_NOAGGREGATION; StatScanCommand* c = new (std::nothrow) StatScanCommand(); if (!c) return E_OUTOFMEMORY;
    HRESULT hr = c->QueryInterface(r, o); c->Release(); return hr;
  }
  IFACEMETHODIMP LockServer(BOOL l) override { if (l) InterlockedIncrement(&g_locks); else InterlockedDecrement(&g_locks); return S_OK; }
};

extern "C" {
STDAPI DllGetClassObject(REFCLSID clsid, REFIID riid, void** out) {
  if (!out) return E_POINTER; *out = nullptr; if (clsid != CLSID_StatScanMenu) return CLASS_E_CLASSNOTAVAILABLE;
  Factory* f = new (std::nothrow) Factory(); if (!f) return E_OUTOFMEMORY; HRESULT hr = f->QueryInterface(riid, out); f->Release(); return hr;
}
STDAPI DllCanUnloadNow() { return (g_objects == 0 && g_locks == 0) ? S_OK : S_FALSE; }
}
