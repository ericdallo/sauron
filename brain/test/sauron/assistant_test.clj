(ns sauron.assistant-test
  (:require [cheshire.core :as json]
            [clojure.string :as str]
            [clojure.test :refer [deftest is testing]]
            [sauron.assistant :as assistant]
            [sauron.config :as config]
            [sauron.conversation :as conversation]
            [sauron.events :as events]
            [sauron.mcp-tools :as mcp-tools]
            [sauron.provider :as provider]
            [sauron.test-helpers :as h]
            [sauron.weather :as weather]))

(defn ^:private turn-events
  "The :turn events whoever watches `ctx` gets while it answers a message in
  each of `conversations`."
  [ctx conversations]
  (let [got (atom [])]
    (events/watch! (:events ctx) :w (fn [text]
                                      (when-let [[_ data] (re-matches #"(?s)event: turn\ndata: (.*)\n\n" text)]
                                        (swap! got conj (:event (json/parse-string data true))))
                                      true))
    (with-redefs [provider/stream-reply! (fn [_ _ on-text _]
                                           (on-text "Hi.")
                                           {:text "Hi."})]
      (with-out-str
        (doseq [id conversations]
          (assistant/reply! ctx {:id id :message "hi"} (fn [_]) (fn [_])))))
    @got))

(deftest turn-numbers
  (let [ctx (assistant/new-context (assoc config/defaults :state-dir (h/temp-dir)))]
    (testing "one count for all conversations, telling every turn apart"
      (is (= [["a" 1] ["b" 2] ["a" 3] ["c" 4]]
             (map (juxt :conversation :n) (turn-events ctx ["a" "b" "a" "c"])))))
    (testing "whose number doesn't grow with them"
      (is (= 4 @(:turns ctx))))))

(deftest quiet-conversations-are-forgotten
  (let [ctx (assistant/new-context (assoc config/defaults :state-dir (h/temp-dir)))
        ttl-ms (* 60 1000 (:conversation-ttl-minutes config/defaults))
        shown #(:turn (events/snapshot (:events ctx)))]
    (turn-events ctx ["voice"])
    (let [ended (:done-at (shown))]
      (testing "not before a conversation's time after the last turn"
        (assistant/forget-quiet! ctx (+ ended ttl-ms -1))
        (is (some? (shown)))
        (is (contains? @(:store ctx) "voice")))
      (testing "then gone from sauron's screens, and from its memory"
        (assistant/forget-quiet! ctx (+ ended ttl-ms 1))
        (is (nil? (shown)))
        (is (= {} @(:store ctx)))))))

(deftest marks-answers-that-read-what-others-wrote
  (let [ctx (assistant/new-context (assoc config/defaults :state-dir (h/temp-dir)))
        answer (fn [id usage tool]
                 (with-redefs [mcp-tools/tools (constantly [{:name "ha__read_mail" :description "Reads mail."
                                                             :parameters {:type "object"} :open-world true}
                                                            {:name "ha__lights" :description "Lights."
                                                             :parameters {:type "object"} :open-world false}])
                               provider/stream-reply! (fn [_ _ on-text on-tool]
                                                        (when tool
                                                          (on-tool {:name tool}))
                                                        (on-text "Done.")
                                                        {:text "Done." :usage usage})]
                   (with-out-str
                     (assistant/reply! ctx {:id id :message "hi"} (fn [_]) (fn [_]))))
                 (peek (get-in @(:store ctx) [id :messages])))]
    (testing "so that sauron learns nothing from them (sauron.learning)"
      (is (= {:role "assistant" :content "Done." :read-others? true} (answer "a" {:web-searches 1} nil))
          "it searched the web")
      (is (= {:role "assistant" :content "Done." :read-others? true} (answer "b" nil "ha__read_mail"))
          "it used a tool whose answers may carry someone else's text"))
    (testing "only those"
      (is (= {:role "assistant" :content "Done."} (answer "c" {:web-searches 0} "ha__lights"))))))

(deftest why-a-turn-failed-in-a-word
  (doseq [[data reason] [[{:type :sauron.providers.http/network-error} "offline"]
                         [{:type :sauron.providers.http/timeout} "timeout"]
                         [{:type :sauron.providers.http/stalled} "timeout"]
                         [{:type :sauron.providers.http/http-error :status 429} "busy"]
                         [{:type :sauron.providers.openai/no-credentials} "login"]
                         [{:type :sauron.providers.http/http-error :status 401} "login"]
                         [{:type :sauron.providers.http/http-error :status 503} "provider"]
                         [{:type :sauron.providers.openai/stream-error} "provider"]
                         [{:type ::anything} "failed"]
                         [nil "failed"]]]
    (is (= reason (assistant/failure-reason (ex-info "quoting what was said" (or data {})))) (pr-str data)))
  (is (= "failed" (assistant/failure-reason (RuntimeException. "boom")))))

(deftest an-answer-cut-off-is-what-was-heard-of-it
  (let [q {:role "user" :content "como vai ser amanhã?"}
        a {:role "assistant" :content "Amanhã faz sol.\nLeve  um casaco."}]
    (testing "cut off after what was said aloud, whitespace aside, and marked so"
      (is (= [q {:role "assistant" :content "Amanhã faz sol. …"}] (assistant/cut [q a] "Amanhã faz  sol."))))
    (testing "dropped when none of it was said"
      (is (= [q] (assistant/cut [q a] ""))))
    (testing "as it is when all of it was"
      (is (= [q a] (assistant/cut [q a] "Amanhã faz sol. Leve um casaco."))))
    (testing "or when there's no answer starting with that"
      (is (= [q a] (assistant/cut [q a] "Amanhã chove.")))
      (is (= [q] (assistant/cut [q] "")))
      (is (= [] (assistant/cut [] ""))))
    (testing "what sauron learns nothing from stays so"
      (is (= [q {:role "assistant" :content "Amanhã faz sol. …" :read-others? true}]
             (assistant/cut [q (assoc a :read-others? true)] "Amanhã faz sol."))))))

(deftest the-model-sees-what-was-heard-of-its-last-answer
  (let [ctx (assistant/new-context (assoc config/defaults :state-dir (h/temp-dir)))
        sent (atom [])]
    (with-redefs [provider/stream-reply! (fn [_ {:keys [messages]} on-text _]
                                           (swap! sent conj messages)
                                           (on-text "Amanhã faz sol. Leve um casaco.")
                                           {:text "Amanhã faz sol. Leve um casaco."})]
      (with-out-str
        (assistant/reply! ctx {:id "voice" :message "como vai ser amanhã?"} (fn [_]) (fn [_]))
        (assistant/reply! ctx {:id "voice" :message "e que horas são?" :cut-off "Amanhã faz sol."}
                          (fn [_]) (fn [_]))))
    (is (= [{:role "user" :content "como vai ser amanhã?"}
            {:role "assistant" :content "Amanhã faz sol. …"}
            {:role "user" :content "e que horas são?"}]
           (remove #(= "developer" (:role %)) (second @sent))))))

(def ^:private outside
  {:place "São Paulo" :now {:temperature 22.4 :condition "overcast" :icon "cloud"} :next-hours [] :days []})

(defn ^:private ask-with-the-weather
  "Asks for the weather, the home's being `known` (a summary, or nil), the
  model using `tools` then answering `pieces`. Returns {:said, what of the
  answer goes out, :sent, the messages the model got, :kept, those the
  conversation keeps, :shown, the weather whoever watches sees}."
  [known tools & pieces]
  (let [ctx (assistant/new-context (assoc config/defaults :state-dir (h/temp-dir)))
        said (atom [])
        sent (atom nil)]
    (with-redefs [weather/at-home (constantly known)
                  provider/stream-reply! (fn [_ {:keys [messages]} on-text on-tool]
                                           (reset! sent messages)
                                           (run! #(on-tool {:name %}) tools)
                                           (run! on-text pieces)
                                           {:text (apply str pieces)})]
      (with-out-str
        (assistant/reply! ctx {:id "voice" :message "temperatura"} #(swap! said conj %) (fn [_]))))
    {:said @said
     :sent @sent
     :kept (get-in @(:store ctx) ["voice" :messages])
     :shown (:place (:weather (events/snapshot (:events ctx))))}))

(deftest the-homes-weather-comes-with-the-question
  (testing "before it and when it is, which the model reads last, and isn't kept"
    (let [{:keys [sent kept]} (ask-with-the-weather outside [] "Faz vinte e dois graus. ☁")]
      (is (= ["developer" "developer" "user"] (map :role sent)))
      (is (= (weather/note outside) (first sent)))
      (is (str/starts-with? (:content (second sent)) "It is now "))
      (is (= [{:role "user" :content "temperatura"} {:role "assistant" :content "Faz vinte e dois graus."}] kept))))
  (testing "not when it isn't known"
    (is (= ["developer" "user"] (map :role (:sent (ask-with-the-weather nil [] "Não sei.")))))))

(deftest an-answer-telling-of-the-homes-weather
  (testing "shows it to whoever watches, its mark neither said nor kept"
    (is (= {:said ["Faz vinte e dois" " graus."] :shown "São Paulo"}
           (select-keys (ask-with-the-weather outside [] "Faz vinte e dois" " graus." " ☁") [:said :shown])))
    (is (= {:said ["Faz " "vinte e dois graus."] :shown "São Paulo"}
           (select-keys (ask-with-the-weather outside [] "☁" " Faz " "vinte e dois graus.") [:said :shown]))
        "wherever the model puts it"))
  (testing "nothing to show for another"
    (is (= {:said ["São dez horas."] :shown nil}
           (select-keys (ask-with-the-weather outside [] "São dez horas.") [:said :shown]))))
  (testing "nor when it isn't known, the mark still neither said nor kept"
    (is (= {:said ["Faz vinte graus."] :shown nil}
           (select-keys (ask-with-the-weather nil ["weather"] "Faz vinte graus." " ☁") [:said :shown]))))
  (testing "nor over what the tool showed, of another place"
    (is (= {:said ["Em Curitiba faz quinze."] :shown nil}
           (select-keys (ask-with-the-weather outside ["weather"] "Em Curitiba faz quinze. ☁") [:said :shown])))))

(deftest a-turn-cut-off-keeps-what-was-asked-and-answered-so-far
  (let [ctx (assistant/new-context (assoc config/defaults :state-dir (h/temp-dir)))
        reply! (fn [cancel answer]
                 (with-redefs [provider/stream-reply! (fn [_ request on-text on-tool]
                                                        (on-tool {:name "web_search"})
                                                        (some-> answer on-text)
                                                        ;; Whoever asked went away.
                                                        (deliver (:cancel request) true)
                                                        (throw (ex-info "The turn was cut off." {})))]
                   (with-out-str
                     (try
                       (assistant/reply! ctx {:id "voice" :message "como vai ser amanhã?" :cancel cancel}
                                         (fn [_]) (fn [_]))
                       (catch clojure.lang.ExceptionInfo _ nil))))
                 (get-in @(:store ctx) ["voice" :messages]))]
    (testing "marked, and so that sauron learns nothing from what it searched (sauron.learning)"
      (is (= [{:role "user" :content "como vai ser amanhã?"}
              {:role "assistant" :content "Amanhã faz sol, com …" :read-others? true}]
             (reply! (promise) "Amanhã faz sol, com"))))
    (testing "stopped rather than failed, for whoever watches"
      (is (= {:ok false :stopped true} (select-keys (:turn (events/snapshot (:events ctx))) [:ok :stopped :error]))))
    (testing "the question alone, when nothing was answered"
      (conversation/forget-all! (:store ctx))
      (is (= [{:role "user" :content "como vai ser amanhã?"}] (reply! (promise) nil))))))
