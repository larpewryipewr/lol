#include "bridge.h"
#include "include/cef_image.h"
#include "include/views/cef_browser_view.h"
#include "include/views/cef_browser_view_delegate.h"
#include "include/views/cef_window.h"
#include "include/views/cef_window_delegate.h"
#ifdef _WIN32
#include "include/cef_sandbox_win.h"
#endif

namespace {
using View = CefRefPtr<CefBrowserView>;
using Window = CefRefPtr<CefWindow>;

class ViewDelegate final : public CefBrowserViewDelegate {
 public:
  cef_runtime_style_t GetBrowserRuntimeStyle() override {
    return CEF_RUNTIME_STYLE_ALLOY;
  }
  IMPLEMENT_REFCOUNTING(ViewDelegate);
};

struct Tab {
  View view;
  CefRefPtr<CefOverlayController> overlay;
  string title, url, error;
};

class Client final : public CefClient,
                     public CefWindowDelegate,
                     public CefLifeSpanHandler,
                     public CefDisplayHandler,
                     public CefLoadHandler,
                     public CefRequestHandler,
                     public CefContextMenuHandler,
                     public CefKeyboardHandler,
                     public CefDownloadHandler,
                     public CefPermissionHandler,
                     public CefDragHandler,
                     public Router::Handler {
 public:
  Client() : router_(Router::Create(CefMessageRouterConfig())) {
    router_->AddHandler(this, false);
  }
  CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
  CefRefPtr<CefDisplayHandler> GetDisplayHandler() override { return this; }
  CefRefPtr<CefLoadHandler> GetLoadHandler() override { return this; }
  CefRefPtr<CefRequestHandler> GetRequestHandler() override { return this; }
  CefRefPtr<CefContextMenuHandler> GetContextMenuHandler() override {
    return this;
  }
  CefRefPtr<CefKeyboardHandler> GetKeyboardHandler() override { return this; }
  CefRefPtr<CefDownloadHandler> GetDownloadHandler() override { return this; }
  CefRefPtr<CefPermissionHandler> GetPermissionHandler() override {
    return this;
  }
  CefRefPtr<CefDragHandler> GetDragHandler() override { return this; }

  cef_runtime_style_t GetWindowRuntimeStyle() override {
    return CEF_RUNTIME_STYLE_ALLOY;
  }
  bool IsFrameless(Window) override { return true; }
  CefSize GetMinimumSize(CefRefPtr<CefView>) override { return {860, 600}; }
  View MakeView(const string& url) {
    return CefBrowserView::CreateBrowserView(
        this, url, CefBrowserSettings(), nullptr, nullptr, new ViewDelegate);
  }
  void OnWindowCreated(Window window) override {
    window_ = window;
    window->SetTitle("LOL Browser");
    CefString folder;
    CefGetPath(PK_DIR_EXE, folder);
    auto iconStream =
        CefStreamReader::CreateForFile(folder.ToString() + "/ui/icon.png");
    if (iconStream) {
      std::vector<char> bytes(256 * 1024);
      auto count = iconStream->Read(bytes.data(), 1, bytes.size());
      auto icon = CefImage::CreateImage();
      if (icon->AddPNG(1, bytes.data(), count)) window->SetWindowAppIcon(icon);
    }
    window->CenterWindow({1300, 840});
    shell_ = MakeView(shellURL);
    window->AddChildView(shell_);
    window->Show();
    shell_->RequestFocus();
  }
  void OnWindowBoundsChanged(Window, const CefRect&) override { Layout(); }
  void OnDraggableRegionsChanged(
      Browser browser, Frame,
      const std::vector<CefDraggableRegion>& regions) override {
    if (IsShell(browser)) window_->SetDraggableRegions(regions);
  }
  void OnWindowDestroyed(Window) override {
    if (api_ && api_->GetRequestStatus() == UR_IO_PENDING) api_->Cancel();
    api_ = nullptr;
    tabs_.clear();
    shell_ = nullptr;
    window_ = nullptr;
    if (!live_) CefQuitMessageLoop();
  }
  void OnAfterCreated(Browser) override { ++live_; }
  void OnBeforeClose(Browser browser) override {
    router_->OnBeforeClose(browser);
    if (!--live_) CefQuitMessageLoop();
  }
  void Layout() {
    if (!window_) return;
    auto size = window_->GetSize();
    for (auto& [id, t] : tabs_) {
      if (!t.overlay || !t.overlay->IsValid()) continue;
      bool visible = id == active_ && t.error.empty();
      if (visible)
        t.overlay->SetBounds(
            {0, 96, size.width - (panel_ ? 370 : 0), size.height - 96});
      t.overlay->SetVisible(visible);
    }
  }
  bool IsShell(Browser browser) {
    return window_ && shell_ && browser->IsSame(shell_->GetBrowser());
  }
  int Find(Browser browser) {
    for (auto& [id, t] : tabs_)
      if (t.view && browser->IsSame(t.view->GetBrowser())) return id;
    return 0;
  }
  void Emit(const string& name, const string& json) {
    if (!window_ || !shell_ || !shell_->GetBrowser()) return;
    auto frame = shell_->GetBrowser()->GetMainFrame();
    if (frame && frame->GetURL() == shellURL)
      frame->ExecuteJavaScript("window.receive?.('" + name + "'," + json + ")",
                               shellURL, 0);
  }
  void State(Browser b) {
    int id = Find(b);
    if (!id) return;
    auto& t = tabs_.at(id);
    auto info = CefDictionaryValue::Create();
    info->SetInt("id", id);
    info->SetString("url", t.url);
    info->SetString("title", t.title.empty() ? t.url : t.title);
    info->SetString("error", t.error);
    info->SetBool("back", b->CanGoBack());
    info->SetBool("forward", b->CanGoForward());
    info->SetBool("loading", b->IsLoading());
    Emit("state", Encode(info));
  }
  void Go(int id, const string& url) {
    auto& tab = tabs_[id];
    tab.url = url;
    tab.title.clear();
    tab.error.clear();
    if (!tab.view) {
      tab.view = MakeView(url);
      tab.overlay =
          window_->AddOverlayView(tab.view, CEF_DOCKING_MODE_CUSTOM, true);
    } else
      tab.view->GetBrowser()->GetMainFrame()->LoadURL(url);
    Layout();
    if (id == active_) tab.view->RequestFocus();
  }
  void Sync() {
    for (auto& [id, t] : tabs_) {
      if (!t.view || !t.view->GetBrowser()) continue;
      auto frame = t.view->GetBrowser()->GetMainFrame();
      if (frame && frame->GetURL() == settingsURL)
        frame->ExecuteJavaScript(
            "window.apply?.(JSON.parse(" + Quote(settings_) + "))", settingsURL,
            0);
    }
  }
  bool OnProcessMessageReceived(Browser b, Frame f, CefProcessId source,
                                CefRefPtr<CefProcessMessage> msg) override {
    return router_->OnProcessMessageReceived(b, f, source, msg);
  }
  bool OnQuery(Browser browser, Frame frame, int64_t, const CefString& text,
               bool, Reply reply) override {
    if (!window_ || !frame->IsMain()) return false;
    auto request = CefParseJSON(text, JSON_PARSER_RFC);
    if (!request || request->GetType() != VTYPE_DICTIONARY) return false;
    auto input = request->GetDictionary();
    string cmd = input->GetString("cmd"), origin = frame->GetURL();
    if (origin == versionURL && cmd == "versions") {
      reply->Success(Versions());
      return true;
    }
    if (origin == settingsURL && Find(browser)) {
      if (cmd == "read")
        reply->Success(settings_);
      else if (cmd == "write" || cmd == "clear") {
        Emit(cmd == "clear" ? "clear" : "settings",
             Quote(input->GetString("value")));
        reply->Success("");
      } else
        return false;
      return true;
    }
    if (!IsShell(browser) || origin != shellURL) return false;
    int id = input->GetInt("id");
    Browser b = tabs_.contains(id) ? tabs_.at(id).view->GetBrowser() : nullptr;
    if (cmd == "go") {
      string url = input->GetString("url");
      if (id <= 0 || (!IsWeb(url) && !IsInternal(url))) return false;
      Go(id, url);
    } else if (cmd == "select") {
      active_ = id;
      Layout();
      if (b)
        tabs_.at(id).view->RequestFocus();
      else
        shell_->RequestFocus();
    } else if (cmd == "close" && b) {
      auto overlay = tabs_.at(id).overlay;
      tabs_.erase(id);
      overlay->Destroy();
    } else if (cmd == "panel") {
      panel_ = input->GetBool("value");
      Layout();
      shell_->RequestFocus();
    } else if (cmd == "back" && b)
      b->GoBack();
    else if (cmd == "forward" && b)
      b->GoForward();
    else if (cmd == "stop" && b)
      b->StopLoad();
    else if (cmd == "reload" && b) {
      if (tabs_.at(id).error.empty())
        b->Reload();
      else
        Go(id, tabs_.at(id).url);
    } else if (cmd == "preferences") {
      settings_ = input->GetString("value");
      Sync();
    } else if (cmd == "min")
      window_->Minimize();
    else if (cmd == "max") {
      if (window_->IsMaximized())
        window_->Restore();
      else
        window_->Maximize();
    } else if (cmd == "quit") {
      reply->Success("");
      window_->Close();
      return true;
    } else if (cmd == "context" && b && IsWeb(b->GetMainFrame()->GetURL())) {
      b->GetMainFrame()->GetText(new TextReader(reply));
      return true;
    } else if (cmd == "api") {
      api_ = ApiClient::Start(input, reply);
      if (!api_) reply->Failure(1, "Invalid endpoint");
      return true;
    } else if (cmd == "cancel" && api_)
      api_->Cancel();
    reply->Success("");
    return true;
  }
  bool OnBeforeBrowse(Browser b, Frame f, CefRefPtr<CefRequest> request, bool,
                      bool redirect) override {
    string url = request->GetURL();
    if (f->IsMain()) {
      if (IsShell(b)) {
        if (url != shellURL) return true;
      } else if (!IsWeb(url) && !(IsInternal(url) && !redirect))
        return true;
      router_->OnBeforeBrowse(b, f);
    }
    return false;
  }
  void OnRenderProcessTerminated(Browser b, TerminationStatus, int,
                                 const CefString&) override {
    router_->OnRenderProcessTerminated(b);
    if (auto id = Find(b)) {
      tabs_.at(id).error = "Процесс вкладки остановлен";
      Layout();
      State(b);
    }
  }
  void OnAddressChange(Browser b, Frame f, const CefString& url) override {
    if (!f->IsMain()) return;
    if (auto id = Find(b)) {
      if (IsWeb(url) || IsInternal(url)) tabs_.at(id).url = url;
      State(b);
    }
  }
  void OnTitleChange(Browser b, const CefString& title) override {
    if (auto id = Find(b)) {
      tabs_.at(id).title = title;
      State(b);
    }
  }
  void OnLoadingStateChange(Browser b, bool, bool, bool) override { State(b); }
  void OnLoadStart(Browser b, Frame f, TransitionType) override {
    if (!f->IsMain()) return;
    if (auto id = Find(b)) {
      tabs_.at(id).error.clear();
      Layout();
      State(b);
    }
  }
  void OnLoadEnd(Browser b, Frame f, int) override {
    if (!f->IsMain() || !IsWeb(f->GetURL())) return;
    if (auto id = Find(b)) {
      auto info = CefDictionaryValue::Create();
      info->SetString("url", f->GetURL());
      info->SetString("title", tabs_.at(id).title);
      Emit("visit", Encode(info));
    }
  }
  void OnLoadError(Browser b, Frame f, ErrorCode code, const CefString& reason,
                   const CefString& url) override {
    if (code == ERR_ABORTED || !f->IsMain()) return;
    if (auto id = Find(b)) {
      tabs_.at(id).error = reason;
      tabs_.at(id).url = url;
      Layout();
      State(b);
    }
  }
  void OpenTab(const string& url, bool background) {
    if (!IsWeb(url)) return;
    auto data = CefDictionaryValue::Create();
    data->SetString("url", url);
    data->SetBool("background", background);
    Emit("open", Encode(data));
  }
  bool OnBeforePopup(Browser, Frame, int, const CefString& url,
                     const CefString&,
                     cef_window_open_disposition_t disposition, bool gesture,
                     const CefPopupFeatures&, CefWindowInfo&,
                     CefRefPtr<CefClient>&, CefBrowserSettings&, Dict&,
                     bool*) override {
    if (gesture) OpenTab(url, disposition == CEF_WOD_NEW_BACKGROUND_TAB);
    return true;
  }
  bool OnOpenURLFromTab(Browser, Frame, const CefString& url,
                        cef_window_open_disposition_t disposition,
                        bool gesture) override {
    if (gesture) OpenTab(url, disposition == CEF_WOD_NEW_BACKGROUND_TAB);
    return true;
  }
  void OnBeforeContextMenu(Browser b, Frame, CefRefPtr<CefContextMenuParams> p,
                           CefRefPtr<CefMenuModel> model) override {
    if (IsShell(b)) return;
    if (!p->GetSelectionText().empty())
      model->AddItem(MENU_ID_USER_FIRST, "Спросить у ИИ о выделенном");
    if (IsWeb(p->GetLinkUrl()))
      model->AddItem(MENU_ID_USER_FIRST + 1, "Открыть в новой вкладке");
  }
  bool OnContextMenuCommand(Browser, Frame, CefRefPtr<CefContextMenuParams> p,
                            int cmd, cef_event_flags_t) override {
    if (cmd == MENU_ID_USER_FIRST)
      Emit("selection",
           Quote(p->GetSelectionText().ToString16().substr(0, 12000)));
    else if (cmd == MENU_ID_USER_FIRST + 1)
      OpenTab(p->GetLinkUrl(), false);
    else
      return false;
    return true;
  }
  bool OnPreKeyEvent(Browser, const CefKeyEvent& e, CefEventHandle,
                     bool*) override {
    if (e.type != KEYEVENT_RAWKEYDOWN || !window_) return false;
    string action;
    int key = e.windows_key_code;
    if ((e.modifiers & EVENTFLAG_CONTROL_DOWN) &&
        !(e.modifiers & EVENTFLAG_ALT_DOWN)) {
      static const std::map<int, string> shortcuts = {
          {'L', "address"},   {'W', "close"},    {'R', "reload"},
          {'B', "bookmarks"}, {'D', "bookmark"}, {'J', "ai"},
          {'H', "history"},   {188, "settings"}};
      if (key == 'T')
        action = (e.modifiers & EVENTFLAG_SHIFT_DOWN) ? "restore" : "new";
      else if (key == 9)
        action = (e.modifiers & EVENTFLAG_SHIFT_DOWN) ? "prev" : "next";
      else if (shortcuts.contains(key))
        action = shortcuts.at(key);
    } else if (key == 116)
      action = "reload";
    else if (e.modifiers & EVENTFLAG_ALT_DOWN) {
      if (key == 37) action = "back";
      if (key == 39) action = "forward";
    }
    if (action.empty()) return false;
    if (action == "address") shell_->RequestFocus();
    Emit("shortcut", Quote(action));
    return true;
  }
  bool OnBeforeDownload(Browser, CefRefPtr<CefDownloadItem>, const CefString&,
                        CefRefPtr<CefBeforeDownloadCallback> cb) override {
    cb->Continue("", true);
    return true;
  }
  bool OnShowPermissionPrompt(
      Browser, uint64_t, const CefString&, uint32_t,
      CefRefPtr<CefPermissionPromptCallback> cb) override {
    cb->Continue(CEF_PERMISSION_RESULT_DENY);
    return true;
  }
  bool OnRequestMediaAccessPermission(
      Browser, Frame, const CefString&, uint32_t,
      CefRefPtr<CefMediaAccessCallback> cb) override {
    cb->Cancel();
    return true;
  }

 private:
  Window window_;
  View shell_;
  CefRefPtr<Router> router_;
  CefRefPtr<CefURLRequest> api_;
  int live_ = 0, active_ = 0;
  bool panel_ = false;
  string settings_ = "{}";
  std::map<int, Tab> tabs_;
  IMPLEMENT_REFCOUNTING(Client);
};

class App final : public CefApp,
                  public CefBrowserProcessHandler,
                  public CefRenderProcessHandler {
 public:
  CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override {
    return this;
  }
  CefRefPtr<CefRenderProcessHandler> GetRenderProcessHandler() override {
    return this;
  }
  void OnRegisterCustomSchemes(
      CefRawPtr<CefSchemeRegistrar> registrar) override {
    registrar->AddCustomScheme("lol", CEF_SCHEME_OPTION_STANDARD |
                                          CEF_SCHEME_OPTION_SECURE |
                                          CEF_SCHEME_OPTION_DISPLAY_ISOLATED);
  }
  void OnContextInitialized() override {
    CefRegisterSchemeHandlerFactory("lol", "", new Resources);
    CefWindow::CreateTopLevelWindow(new Client);
  }
  void OnWebKitInitialized() override {
    router_ = CefMessageRouterRendererSide::Create(CefMessageRouterConfig());
  }
  void OnContextCreated(Browser b, Frame f,
                        CefRefPtr<CefV8Context> context) override {
    if (f->IsMain() && (f->GetURL() == shellURL || IsInternal(f->GetURL())))
      router_->OnContextCreated(b, f, context);
  }
  void OnContextReleased(Browser b, Frame f,
                         CefRefPtr<CefV8Context> context) override {
    router_->OnContextReleased(b, f, context);
  }
  bool OnProcessMessageReceived(Browser b, Frame f, CefProcessId source,
                                CefRefPtr<CefProcessMessage> message) override {
    return router_->OnProcessMessageReceived(b, f, source, message);
  }

 private:
  CefRefPtr<CefMessageRouterRendererSide> router_;
  IMPLEMENT_REFCOUNTING(App);
};

int Run(const CefMainArgs& args, void* sandbox) {
  CefRefPtr<App> app = new App;
  int code = CefExecuteProcess(args, app, sandbox);
  if (code >= 0) return code;
  CefSettings settings;
  CefString(&settings.locale) = "ru";
  string profile;
  if (auto test = getenv("LOL_PROFILE")) profile = test;
#ifdef _WIN32
  else
    profile = CefString(_wgetenv(L"LOCALAPPDATA")).ToString() +
              "/LOL Browser/Profile";
#else
  else if (auto config = getenv("XDG_CONFIG_HOME"))
    profile = string(config) + "/lol-browser-cef";
  else
    profile = string(getenv("HOME")) + "/.config/lol-browser-cef";
#endif
  CefString(&settings.root_cache_path) = profile;
  CefString(&settings.cache_path) = profile + "/Default";
  if (!CefInitialize(args, settings, app, sandbox)) return CefGetExitCode();
  CefRunMessageLoop();
  CefShutdown();
  return 0;
}
}  // namespace

#ifdef _WIN32
CEF_BOOTSTRAP_EXPORT int RunWinMain(HINSTANCE instance, LPWSTR, int,
                                    void* sandbox, cef_version_info_t*) {
  return Run(CefMainArgs(instance), sandbox);
}
#else
int main(int argc, char** argv) {
  return Run(CefMainArgs(argc, argv), nullptr);
}
#endif
