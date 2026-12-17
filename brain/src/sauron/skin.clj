(ns sauron.skin
  "sauron's skins (skins/ in the repo): pages showing what sauron is up to,
  served from the `skin.dir` setting, each in a folder of its own with the
  files next to it: the station's at /station/ (where / sends), the
  desktop's at /desktop/, and what they share at /shared/. They watch
  `GET /v1/events` (sauron.events), from the same origin."
  (:require [babashka.fs :as fs]
            [clojure.string :as str]))

;; What the skins are made of: the pages, and their fonts
;; (body/packages/sauron-skins.nix). Their QR codes are sauron's (`GET /v1/qr`).
(def ^:private content-types
  {"html" "text/html; charset=utf-8"
   "css" "text/css; charset=utf-8"
   "js" "text/javascript; charset=utf-8"
   "ttf" "font/ttf"})

;; The pages only talk to sauron, and show nothing from elsewhere but the
;; pictures of what plays (sauron-music's artwork, https).
(def ^:private policy
  "default-src 'self'; img-src 'self' https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

;; Where / sends: the page for a screen next to sauron.
(def ^:private home "/station/")

(defn file
  "The file of `dir` at `uri` (a folder's being its index.html), or nil: only
  plain names (no .., no hidden files, nothing to decode), of the types above."
  [dir uri]
  (when (and dir (re-matches #"(/[A-Za-z0-9_-][A-Za-z0-9._-]*)+/?" uri))
    (let [f (fs/path dir (cond-> (subs uri 1) (str/ends-with? uri "/") (str "index.html")))]
      (when (and (fs/regular-file? f) (contains? content-types (fs/extension f)))
        f))))

(defn response
  "The response serving `uri` from the skins in `dir`, or nil: / sends to
  the station's page, with the same `query` (a query string, or nil)."
  [dir uri query]
  (when dir
    (if (= "/" uri)
      {:status 302
       :headers {"Location" (cond-> home
                              (and query (re-matches #"[A-Za-z0-9._~%&=+-]+" query)) (str "?" query))
                 "Cache-Control" "no-cache"}}
      (when-let [f (file dir uri)]
        (let [type (content-types (fs/extension f))]
          {:status 200
           :headers (cond-> {"Content-Type" type
                             "Cache-Control" "no-cache"
                             "X-Content-Type-Options" "nosniff"}
                      (= "html" (fs/extension f)) (assoc "Content-Security-Policy" policy))
           :body (fs/file f)})))))
