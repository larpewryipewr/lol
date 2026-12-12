#pragma once
#include <map>
#include <string>
#include <vector>

#include "include/cef_app.h"
#include "include/cef_parser.h"
#include "include/cef_path_util.h"
#include "include/cef_scheme.h"
#include "include/cef_urlrequest.h"
#include "include/cef_version.h"
#include "include/cef_version_info.h"
#include "include/wrapper/cef_message_router.h"
#include "include/wrapper/cef_stream_resource_handler.h"

using Browser = CefRefPtr<CefBrowser>;
using Frame = CefRefPtr<CefFrame>;
using Dict = CefRefPtr<CefDictionaryValue>;
using Router = CefMessageRouterBrowserSide;
using Reply = CefRefPtr<Router::Callback>;
using std::string;

constexpr char shellURL[] = "lol://browser/";
constexpr char settingsURL[] = "lol://settings/";
constexpr char versionURL[] = "lol://version/";

inline bool IsInternal(const string& url) {
  return url == settingsURL || url == versionURL;
}
inline bool IsWeb(const string& url) {
  CefURLParts parts;
  return CefParseURL(url, parts) && !CefString(&parts.host).empty() &&
         CefString(&parts.username).empty() &&
         CefString(&parts.password).empty() &&
         (CefString(&parts.scheme) == "https" ||
          CefString(&parts.scheme) == "http");
}
inline string Encode(Dict data) {
  auto value = CefValue::Create();
  value->SetDictionary(data);
  return CefWriteJSON(value, JSON_WRITER_DEFAULT).ToString();
}
inline string Quote(const CefString& text) {
  auto value = CefValue::Create();
  value->SetString(text);
  return CefWriteJSON(value, JSON_WRITER_DEFAULT).ToString();
}
inline string Versions() {
  cef_version_info_t v{};
  v.size = sizeof(v);
  cef_version_info_all(&v);
  auto data = CefDictionaryValue::Create();
  using std::to_string;
  data->SetString("app", LOL_VERSION);
  data->SetString("chromium", to_string(v.chrome_version_major) + "." +
                                  to_string(v.chrome_version_minor) + "." +
                                  to_string(v.chrome_version_build) + "." +
                                  to_string(v.chrome_version_patch));
  data->SetString("cef", to_string(v.cef_version_major) + "." +
                             to_string(v.cef_version_minor) + "." +
                             to_string(v.cef_version_patch));
#ifdef _WIN32
  data->SetString("platform", "Windows x86-64");
#else
  data->SetString("platform", "Linux x86-64");
#endif
  return Encode(data);
}

// An exact allowlist prevents the custom scheme from becoming a file reader.
class Resources final : public CefSchemeHandlerFactory {
 public:
  CefRefPtr<CefResourceHandler> Create(Browser, Frame, const CefString&,
                                       CefRefPtr<CefRequest> request) override {
    static const std::map<string, string> files = {
        {"index.html", "text/html"},
        {"internal.html", "text/html"},
        {"style.css", "text/css"},
        {"internal.css", "text/css"},
        {"icon.png", "image/png"},
        {"icons.js", "text/javascript"},
        {"core.js", "text/javascript"},
        {"ai.js", "text/javascript"},
        {"browser.js", "text/javascript"},
        {"ui.js", "text/javascript"},
        {"wallpaper.js", "text/javascript"},
        {"internal.js", "text/javascript"}};
    string url = request->GetURL();
    string file;
    for (string base : {shellURL, settingsURL, versionURL}) {
      if (!url.starts_with(base)) continue;
      file = url.substr(base.size());
      if (file.empty())
        file = base == shellURL ? "index.html" : "internal.html";
      else if (file.ends_with(".html"))
        return nullptr;
      if (base != shellURL && file != "internal.html" &&
          file != "internal.css" && file != "internal.js" &&
          file != "icon.png" && file != "icons.js")
        return nullptr;
      break;
    }
    if (!files.contains(file)) return nullptr;
    CefString folder;
    CefGetPath(PK_DIR_EXE, folder);
    auto stream =
        CefStreamReader::CreateForFile(folder.ToString() + "/ui/" + file);
    if (!stream) return nullptr;
    CefResponse::HeaderMap headers;
    headers.emplace("Cache-Control", "no-store");
    headers.emplace("Content-Security-Policy",
                    "frame-ancestors 'none'; object-src 'none'");
    return new CefStreamResourceHandler(200, "OK", files.at(file), headers,
                                        stream);
  }
  IMPLEMENT_REFCOUNTING(Resources);
};

class TextReader final : public CefStringVisitor {
 public:
  explicit TextReader(Reply reply) : reply_(reply) {}
  void Visit(const CefString& text) override {
    reply_->Success(CefString(text.ToString16().substr(0, 12000)));
  }

 private:
  Reply reply_;
  IMPLEMENT_REFCOUNTING(TextReader);
};

// CefURLRequest uses Chromium networking, with neither stored credentials nor
// redirects. API keys never cross into the page being viewed.
class ApiClient final : public CefURLRequestClient {
 public:
  explicit ApiClient(Reply reply) : reply_(reply) {}
  static CefRefPtr<CefURLRequest> Start(Dict input, Reply reply) {
    string url = input->GetString("url");
    CefURLParts parts;
    if (!IsWeb(url) || !CefParseURL(url, parts)) return nullptr;
    string host = CefString(&parts.host);
    if (CefString(&parts.scheme) != "https" && host != "localhost" &&
        host != "127.0.0.1" && host != "[::1]")
      return nullptr;
    auto request = CefRequest::Create();
    request->SetURL(url);
    request->SetFlags(UR_FLAG_STOP_ON_REDIRECT | UR_FLAG_DISABLE_CACHE |
                      UR_FLAG_NO_RETRY_ON_5XX);
    auto headers = input->GetDictionary("headers");
    if (!headers) return nullptr;
    for (auto key : {"Content-Type", "Authorization", "x-api-key",
                     "anthropic-version", "x-goog-api-key"}) {
      if (headers->HasKey(key))
        request->SetHeaderByName(key, headers->GetString(key), true);
    }
    if (input->HasKey("body")) {
      string body = input->GetString("body");
      auto post = CefPostData::Create();
      auto elem = CefPostDataElement::Create();
      elem->SetToBytes(body.size(), body.data());
      post->AddElement(elem);
      request->SetMethod("POST");
      request->SetPostData(post);
    }
    return CefURLRequest::Create(request, new ApiClient(reply), nullptr);
  }
  void OnRequestComplete(CefRefPtr<CefURLRequest> request) override {
    auto response = request->GetResponse();
    if (!response || request->GetRequestStatus() != UR_SUCCESS) {
      reply_->Failure(1, "API request failed");
      return;
    }
    auto data = CefDictionaryValue::Create();
    data->SetInt("status", response->GetStatus());
    data->SetString("body", body_);
    reply_->Success(Encode(data));
  }
  void OnDownloadData(CefRefPtr<CefURLRequest> request, const void* bytes,
                      size_t size) override {
    if (body_.size() + size > 8 * 1024 * 1024)
      request->Cancel();
    else
      body_.append(static_cast<const char*>(bytes), size);
  }
  void OnDownloadProgress(CefRefPtr<CefURLRequest>, int64_t, int64_t) override {
  }
  void OnUploadProgress(CefRefPtr<CefURLRequest>, int64_t, int64_t) override {}
  bool GetAuthCredentials(bool, const CefString&, int, const CefString&,
                          const CefString&,
                          CefRefPtr<CefAuthCallback>) override {
    return false;
  }

 private:
  Reply reply_;
  string body_;
  IMPLEMENT_REFCOUNTING(ApiClient);
};
