(ns sauron.server-test
  (:require [babashka.fs :as fs]
            [clojure.test :refer [deftest is testing]]
            [sauron.config :as config]
            [sauron.server :as server]
            [sauron.test-helpers :as h]))

(defn ^:private start [config]
  (binding [*out* (java.io.StringWriter.)]
    (server/start! (-> config
                       (assoc :state-dir (h/temp-dir))
                       (assoc-in [:server :port] 0)))))

(deftest stop-stops-the-nrepl
  (let [port (h/free-port)
        srv (start (assoc config/defaults :nrepl {:enable true :host "127.0.0.1" :port port}))]
    (with-open [_ (java.net.Socket. "127.0.0.1" (int port))]
      (is true "the nREPL listens"))
    (server/stop! srv)
    (is (thrown? java.net.ConnectException (java.net.Socket. "127.0.0.1" (int port))))))

(deftest the-running-servers-context
  (let [srv (start config/defaults)]
    (is (= (:ctx srv) @server/current))
    (testing "until it stops"
      (server/stop! srv)
      (is (nil? @server/current)))))

(deftest looks-up-the-homes-weather
  (let [asked (promise)
        fake (h/start-handler! (fn [{:keys [uri]}] (deliver asked uri) {:status 503}))
        srv (start (assoc config/defaults
                          :location {:city "Campinas"}
                          :weather {:enable true
                                    :geocoding-url (str (:url fake) "/search")
                                    :forecast-url (str (:url fake) "/forecast")}))]
    (try
      (is (= "/search" (deref asked 5000 nil)) "for questions to come with it")
      (finally
        (server/stop! srv)
        ((:stop! fake))))))

(deftest says-the-model-as-changed-by-asking
  (let [dir (h/temp-dir)
        _ (spit (str (fs/path dir "settings.json")) "{\"providers\": {\"openai\": {\"model\": \"gpt-6-astra\"}}}")
        log (java.io.StringWriter.)
        srv (binding [*out* log]
              (server/start! (-> config/defaults
                                 (assoc :state-dir dir)
                                 (assoc-in [:providers :openai :api-key-env] "SAURON_TEST_KEY")
                                 (assoc-in [:server :port] 0))))]
    (try
      (is (re-find #"listening on .* model=gpt-6-astra\)" (str log)))
      (finally (server/stop! srv)))))
