(ns sauron.prompt
  "The system prompt: a Selmer template, the built-in one of sauron's place
  (the `place` setting: resources/sauron/prompts/home.md or desktop.md,
  sharing parts of theirs through includes; brain/README.md lists the
  variables) or the `systemPrompt`/`systemPromptFile` setting, rendered with
  the settings, what sauron knows of its machine (sauron.place) and the
  current date and time. The `instructions` setting is appended. The date and
  time also come with each question (`time-note`)."
  (:require [clojure.java.io :as io]
            [clojure.string :as str]
            [sauron.config :as config]
            [sauron.place :as place]
            [sauron.provider :as provider]
            [selmer.parser :as selmer]
            [selmer.util :as selmer-util])
  (:import (java.time ZoneId ZonedDateTime)
           (java.time.format DateTimeFormatter)
           (java.util Locale)))

(def ^:private date-time-format
  (DateTimeFormatter/ofPattern "EEEE, MMMM d, yyyy, HH:mm" Locale/ENGLISH))

(defn now
  "The current date and time in the configured (or the system's) time zone."
  [config]
  (ZonedDateTime/now (ZoneId/of (config/timezone config))))

(defn format-date-time
  "e.g. \"Thursday, October 15, 2026, 15:32\"."
  [^ZonedDateTime t]
  (.format date-time-format t))

(defn template
  "The template in use: the setting's, else its place's."
  [{:keys [system-prompt system-prompt-file place]}]
  (cond
    (not (str/blank? system-prompt)) system-prompt
    system-prompt-file (slurp system-prompt-file)
    :else (slurp (io/resource (str "sauron/prompts/" place ".md")))))

(defn time-note
  "What sauron says just before each question: when it is, at instant `now`
  (a ZonedDateTime). It isn't in the built-in system prompt, which stays
  the same from a turn to the next, so that the provider can cache it with
  the conversation before the question."
  [^ZonedDateTime now]
  {:role "developer"
   :content (format "It is now %s (%s time zone)." (format-date-time now) (.getZone now))})

(defn ^:private location-str [{:keys [city region country]}]
  (->> [city region country]
       (remove str/blank?)
       (str/join ", ")))

(defn variables
  "What templates can use, at instant `now` (a ZonedDateTime), knowing
  `memory` (what sauron remembers, sauron.memory), whether the answer is
  `written` (read on a screen, not aloud), and what it knows of its
  `machine` (sauron.place/facts, with :about, the gist of it in a line)."
  [config ^ZonedDateTime now {:keys [memory written machine]}]
  {:name (:name config)
   :place (:place config)
   :language (:language config)
   :now (format-date-time now)
   :timezone (str (.getZone now))
   :location (not-empty (location-str (:location config)))
   :model (provider/model config)
   :web_search (boolean (get-in (config/provider-config config) [:web-search :enable]))
   :weather (boolean (get-in config [:weather :enable]))
   :hands (boolean (get-in config [:hands :socket]))
   :machine (some-> (not-empty machine) (assoc :about (place/about machine)))
   :memory (not-empty (vec memory))
   :written (boolean written)})

(defn system-prompt
  "The system prompt for `config` at instant `now` (a ZonedDateTime), with
  what sauron knows besides (see `variables`), without the blank lines what
  the template left out leaves."
  ([config now]
   (system-prompt config now {}))
  ([{:keys [instructions] :as config} now known]
   (let [prompt (-> (selmer-util/without-escaping (selmer/render (template config) (variables config now known)))
                    (str/replace #"\n{3,}" "\n\n")
                    str/trim)]
     (cond-> prompt
       (not (str/blank? instructions)) (str "\n\n" (str/trim instructions))))))

(defn problems
  "What's wrong with the prompt settings: a template that doesn't render."
  [config]
  (try
    (system-prompt config (now config))
    nil
    (catch Exception e
      [(format "%s: the template doesn't render: %s"
               (if (:system-prompt-file config) "systemPromptFile" "systemPrompt")
               (ex-message e))])))
