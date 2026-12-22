(ns sauron.server
  "The server: sauron's HTTP API (sauron.api) and, when enabled, an nREPL, with
  what runs in the background: pings to whoever watches what sauron is up
  to, and to sauron-voice, keeping what they know of its usage current, and of
  how an update goes (sauron.update), a sign-in with a code going while
  sauron has nothing to pay with, for its skin to show (sauron.signin), its
  music going down while someone talks to it, and sauron-voice told whether
  it plays (sauron.music), what it learns from conversations once they go
  quiet (sauron.learning), forgetting them later, its screens cleared
  (sauron.assistant/forget-quiet!), the timers going off (sauron.timers), what
  it knows of its machine read again now and then (sauron.place), and the
  home's weather looked up again, to go with questions (sauron.weather)."
  (:require [babashka.nrepl.server :as nrepl]
            [sauron.api :as api]
            [sauron.assistant :as assistant]
            [sauron.config :as config]
            [sauron.connect :as connect]
            [sauron.credentials :as credentials]
            [sauron.events :as events]
            [sauron.learning :as learning]
            [sauron.log :as log]
            [sauron.music :as music]
            [sauron.place :as place]
            [sauron.provider :as provider]
            [sauron.servers :as servers]
            [sauron.signin :as signin]
            [sauron.timers :as timers]
            [sauron.update :as update]
            [sauron.usage :as usage]
            [sauron.voice :as voice]
            [sauron.weather :as weather]
            [org.httpkit.server :as http]))

;; Context of the running server, handy from the nREPL, e.g.
;; (swap! (:config @current) assoc-in [:providers :openai :reasoning-effort] "medium")
(defonce current (atom nil))

;; How often watchers get a ping: it finds those gone, and keeps proxies from
;; closing the connection.
(def ^:private ping-ms 15000)

;; How old what sauron knows of the subscription's limits gets before it asks
;; again: they're also used elsewhere (ChatGPT, Codex), and reset as time goes
;; by. It checks every minute, so that a sign-in, or a new day, shows soon.
(def ^:private quota-max-age-s (* 5 60))
(def ^:private usage-check-ms (* 60 1000))

;; How soon a new sign-in shows once the last one is over
;; (sauron.signin/keep-up!).
(def ^:private login-check-ms (* 10 1000))

;; How soon whoever watches sees how an update goes: a small file to read.
(def ^:private update-check-ms 1000)

;; How often MCP servers unused for a while are stopped (sauron.servers).
(def ^:private servers-check-ms (* 60 1000))

;; How often sauron sees whether it's time to ask its player whether it plays
;; (sauron.music/keep-up!): reading an atom, mostly.
(def ^:private music-check-ms 1000)

;; How often sauron looks for conversations gone quiet, to learn from them
;; (sauron.learning): reading atoms, mostly.
(def ^:private learn-check-ms (* 30 1000))

;; How often sauron sees whether a timer is due (sauron.timers): reading an atom.
(def ^:private timers-check-ms 1000)

;; How often sauron sees whether its last turns ended a conversation's time
;; ago, to forget them (sauron.assistant/forget-quiet!): reading atoms.
(def ^:private forget-check-ms (* 30 1000))

;; How often sauron reads what it knows of its machine again (sauron.place):
;; a few small files, and loginctl twice.
(def ^:private machine-check-ms (* 10 60 1000))

;; How often sauron sees whether the home's weather is due to be looked up
;; again (sauron.weather/refresh-home!): reading atoms, mostly.
(def ^:private weather-check-ms (* 60 1000))

(defn ^:private every!
  "Runs `f` every `ms`, in the background, starting now or after `ms`
  (`now?`). Returns the future, to cancel."
  [ms now? f]
  (future
    (when-not now? (Thread/sleep ms))
    (loop []
      (try (f)
           (catch InterruptedException e (throw e))
           (catch Exception e (log/info "a background task failed:" (.getSimpleName (class e)))))
      (Thread/sleep ms)
      (recur))))

(defn ^:private watch-connected!
  "Once a session connected something (sauron.connect), whoever watches
  learns how sauron is now: what's connected to it, how it's paid."
  [ctx]
  (add-watch (:connect ctx) ::connected
             (fn [_ _ before after]
               (when (and (= "done" (:status after))
                          (not (and (= "done" (:status before)) (= (:generation before) (:generation after)))))
                 (assistant/publish-status! ctx)))))

(defn start!
  "Starts the HTTP server, and the nREPL server when enabled.
  Returns {:ctx :server :port :nrepl :background}."
  [config]
  (credentials/migrate! (config/state-dir config))
  (let [ctx (assistant/new-context config)
        {:keys [host port]} (:server config)
        ;; Through the var, so nREPL redefinitions of `route` apply live.
        server (http/run-server #(#'api/route ctx %) {:ip host :port port :legacy-return-value? false})
        port (http/server-port server)
        ;; As changed by asking (sauron.settings), the model say.
        {:keys [provider auth model]} (provider/describe-quietly @(:config ctx))]
    (reset! current ctx)
    (watch-connected! ctx)
    (music/watch-voice! ctx)
    (timers/watch-voice! ctx)
    (assistant/publish-status! ctx)
    (events/publish! (:events ctx) {:type :timers :timers (timers/view @(:timers ctx))})
    (log/info (format "listening on http://%s:%d (provider=%s auth=%s model=%s)" host port provider auth model))
    {:ctx ctx
     :server server
     :port port
     :background [(every! ping-ms false #(do (events/ping! (:events ctx))
                                             (voice/ping! (:voice ctx))))
                  (every! usage-check-ms true #(usage/refresh! ctx quota-max-age-s
                                                               (quot (System/currentTimeMillis) 1000)))
                  (every! login-check-ms true #(signin/keep-up! ctx))
                  (let [seen (atom nil)]
                    (every! update-check-ms true #(update/watch! ctx seen)))
                  (every! servers-check-ms false #(servers/stop-idle! ctx))
                  (let [last-checked (atom 0)]
                    (every! music-check-ms true #(music/keep-up! ctx last-checked (System/currentTimeMillis))))
                  (let [learned (atom {})]
                    (every! learn-check-ms false #(learning/learn! ctx learned (System/currentTimeMillis))))
                  (every! timers-check-ms true #(timers/tick! ctx (System/currentTimeMillis)))
                  (every! forget-check-ms false #(assistant/forget-quiet! ctx (System/currentTimeMillis)))
                  (every! machine-check-ms true #(place/refresh! ctx))
                  (every! weather-check-ms true #(weather/refresh-home! @(:config ctx)))]
     :nrepl (when (get-in config [:nrepl :enable])
              (nrepl/start-server! (select-keys (:nrepl config) [:host :port])))}))

(defn stop!
  "Stops what `start!` started, and the session connecting something, if
  one is open, sauron leaving the network (sauron.connect)."
  [{:keys [ctx server nrepl background]}]
  (run! future-cancel background)
  (when nrepl
    (nrepl/stop-server! nrepl))
  (remove-watch (:connect ctx) ::connected)
  (music/unwatch-voice! ctx)
  (timers/unwatch-voice! ctx)
  (connect/stop! ctx)
  (servers/stop-all! ctx)
  (http/server-stop! server)
  (compare-and-set! current ctx nil))

(defn serve!
  "Starts the servers and blocks forever."
  [config]
  (start! config)
  @(promise))
