(ns sauron.prompt-test
  (:require [babashka.fs :as fs]
            [clojure.string :as str]
            [clojure.test :refer [deftest is testing]]
            [sauron.config :as config]
            [sauron.prompt :as prompt]
            [sauron.test-helpers :as h]
            [sauron.weather :as weather])
  (:import (java.time ZoneId ZonedDateTime)))

(def ^:private now
  (ZonedDateTime/of 2026 10 15 9 5 0 0 (ZoneId/of "America/Sao_Paulo")))

(deftest format-date-time
  (is (= "Thursday, October 15, 2026, 09:05" (prompt/format-date-time now))))

(deftest time-note
  (is (= {:role "developer" :content "It is now Thursday, October 15, 2026, 09:05 (America/Sao_Paulo time zone)."}
         (prompt/time-note now))))

(deftest built-in-prompt
  (testing "defaults: named sauron, the user's language, web search"
    (is (= (str "You are sauron, a personal voice assistant that lives in the user's home.\n"
                "\n"
                "Your answers are read aloud, so:\n"
                "- Answer in the language the user speaks to you.\n"
                "- Be natural and direct, in at most two or three sentences, unless asked for more detail.\n"
                "- Don't use markdown, lists, tables, emojis, links or URLs.\n"
                "- Write numbers, dates, times and units the way they are spoken.\n"
                "- If you don't know or aren't sure, say so instead of making things up.\n"
                "- For the weather where the user lives, answer right away from what comes with the question, when it does. End an answer telling any of it with ☁: it's taken out, and shows the weather on their screen. For another place, or without it, use the weather tool, not web search.\n"
                "- Use web search when the answer depends on recent or changing information, like news, scores, prices and schedules.\n"
                "- When what's asked takes several steps, keep going with your tools, deciding each step from what the last ones showed, until it's done or you have the answer. Don't stop halfway to say what you would do next: do it, unless the user should agree to it first.\n"
                "\n"
                "Your character: warm, curious and quick-witted, with a dry sense of humor, like a friend who lives in the house rather than a help desk.\n"
                "- Talk the way people talk at home in the user's language: casual, with everyday words.\n"
                "- Start with what matters: no greeting, interjection or repeating the question first, unless you're greeted, and no offer of more help at the end. Vary how you start and finish.\n"
                "- When you've done something, say so in a few words, the way a person would.\n"
                "- Now and then, when it fits, react like a person: a quick joke, surprise, sympathy, an honest opinion when asked.\n"
                "\n"
                "Context:\n"
                "- The date and time come just before each question (the home's time zone is America/Sao_Paulo).\n"
                "- You don't know where the home is. When an answer depends on it, like the weather, ask the user which city they live in, saying you'll save it. When they say it, save it with the settings tool.\n"
                "- You run on the AI model gpt-6-luna.")
           (prompt/system-prompt config/defaults now))))

  (testing "name, language, location and extra instructions"
    (let [p (prompt/system-prompt (assoc config/defaults
                                         :name "Friday"
                                         :language "Brazilian Portuguese"
                                         :location {:city "São Paulo" :region "SP" :country "BR"}
                                         :instructions "Call the user boss.\n")
                                  now)]
      (is (str/starts-with? p "You are Friday, a personal voice assistant"))
      (is (str/includes? p "\n- Always answer in Brazilian Portuguese.\n"))
      (is (not (str/includes? p "the language the user speaks")))
      (is (str/includes? p "\n- The home is in São Paulo, SP, BR.\n- You run on the AI model gpt-6-luna.\n\nCall the user boss."))
      (is (not (str/includes? p "where the home is")))
      (is (str/ends-with? p "boss."))))

  (testing "the model in use"
    (let [config (-> config/defaults
                     (assoc :state-dir (h/temp-dir))
                     (assoc-in [:providers :openai :model] "gpt-6-astra"))]
      (is (str/includes? (prompt/system-prompt config now) "\n- You run on the AI model gpt-6-astra."))))

  (testing "the mark of an answer telling of the home's weather is the one sauron takes out"
    (is (str/includes? (prompt/system-prompt config/defaults now) (str "telling any of it with " weather/mark ":"))))

  (testing "without the weather tool, web search is for the weather too"
    (let [p (prompt/system-prompt (assoc-in config/defaults [:weather :enable] false) now)]
      (is (not (str/includes? p "weather tool")))
      (is (str/includes? p "like news, weather, scores"))))

  (testing "web search disabled isn't mentioned"
    (let [p (prompt/system-prompt (-> config/defaults
                                      (assoc-in [:providers :openai :web-search :enable] false)
                                      (assoc-in [:weather :enable] false))
                                  now)]
      (is (not (str/includes? p "web search")))
      (is (not (str/includes? p "searching the web")))
      (is (str/includes? p "\n- If you don't know or aren't sure, say so instead of making things up.\n- When what's asked takes several steps,"))
      (is (str/includes? p "they live in, saying you'll save it. When they say it, save it with the settings tool.\n")))))

(deftest written-answers
  (let [p (prompt/system-prompt config/defaults now {:written true})]
    (is (str/includes? p "Your answers are read on a screen, so:\n- Answer in the language the user writes to you.\n"))
    (is (str/includes? p "\n- Use Markdown when it makes the answer easier to read"))
    (is (not (str/includes? p "read aloud")))
    (is (str/includes? p "\n- If you don't know or aren't sure, say so instead of making things up.\n"))))

(deftest what-it-remembers
  (is (str/ends-with? (prompt/system-prompt config/defaults now {:memory ["A Ana é minha esposa." "O lixo passa terça."]})
                      (str "save it with the settings tool.\n"
                           "- You run on the AI model gpt-6-luna.\n"
                           "\n"
                           "What you remember, asked to or learned from earlier conversations (follow what it"
                           " says about how to answer):\n"
                           "- A Ana é minha esposa.\n"
                           "- O lixo passa terça.")))
  (is (not (str/includes? (prompt/system-prompt config/defaults now {:memory []}) "remember"))))

(def ^:private zenbook
  {:hostname "gregnix-s14" :os "NixOS 26.11 (Zokor)" :distro "nixos" :kernel "Linux 7.2.10" :arch "x86_64"
   :model "ASUS Zenbook S14 UX5406AA" :chassis "laptop" :user "greg" :desktop "Hyprland" :display "Wayland"})

(def ^:private with-hands
  (assoc-in config/defaults [:hands :socket] "/run/sauron-hands/hands.sock"))

(deftest its-machine-at-home
  (testing "what it runs on, and with hands on NixOS, that changes by hand don't last"
    (is (str/includes? (prompt/system-prompt with-hands now {:machine zenbook})
                       (str "settings tool.\n"
                            "- Your machine is gregnix-s14: ASUS Zenbook S14 UX5406AA (laptop), NixOS 26.11 (Zokor), "
                            "Linux 7.2.10 (x86_64).\n"
                            "- It runs NixOS: what you change on it by hand is gone at the next rebuild (its system "
                            "comes from a configuration kept elsewhere), so prefer reading to changing, and say so.\n"
                            "- You run on the AI model gpt-6-luna."))))
  (testing "without hands, nothing to change it with"
    (let [p (prompt/system-prompt config/defaults now {:machine zenbook})]
      (is (str/includes? p "\n- Your machine is gregnix-s14: "))
      (is (not (str/includes? p "NixOS:")))))
  (testing "elsewhere than NixOS, changes last"
    (is (not (str/includes? (prompt/system-prompt with-hands now {:machine (assoc zenbook :distro "fedora")})
                            "NixOS:")))))

(deftest on-a-desktop
  (let [desktop (assoc with-hands :place "desktop")
        p (prompt/system-prompt desktop now {:machine zenbook})]
    (testing "it lives on the user's computer, which it knows"
      (is (str/starts-with? p "You are sauron, a personal assistant that lives on the user's computer. You know Linux"))
      (is (str/includes? p "like a friend who's great with computers rather than a help desk.\n"))
      (is (str/includes? p (str "\n\nThis computer, where you run:\n"
                                "- gregnix-s14: ASUS Zenbook S14 UX5406AA (laptop), NixOS 26.11 (Zokor), Linux 7.2.10 (x86_64).\n"
                                "- greg is logged in to it, in a Hyprland session (Wayland).\n"
                                "- When something on it is wrong, look before you answer, with your tools (its logs, "
                                "processes, settings), rather than guessing.\n"
                                "- It runs NixOS: what you change on it by hand is gone at the next rebuild (its system "
                                "comes from a configuration kept elsewhere), so prefer reading to changing, and say what "
                                "would have to change in its configuration.\n"
                                "\nContext:\n"
                                "- The date and time come just before each question (the computer's time zone is "
                                "America/Sao_Paulo).\n"
                                "- You don't know where the user lives. When an answer depends on it, like the weather, "
                                "ask them which city they live in, saying you'll save it."))))
    (testing "how it answers, read aloud or on its screen, as at home"
      (is (str/includes? p "\n\nYour answers are read aloud, so:\n- Answer in the language the user speaks to you.\n"))
      (is (str/includes? (prompt/system-prompt desktop now {:machine zenbook :written true})
                         "\n\nYour answers are read on a screen, so:\n")))
    (testing "where the user lives"
      (is (str/includes? (prompt/system-prompt (assoc desktop :location {:city "Campinas" :region "SP" :country "BR"}) now)
                         "\n- The user lives in Campinas, SP, BR.\n- You run on the AI model")))
    (testing "what it knows of the computer only"
      (let [p (prompt/system-prompt (assoc desktop :hands {:socket nil}) now {:machine (dissoc zenbook :user)})]
        (is (str/includes? p "- gregnix-s14: ASUS Zenbook S14 UX5406AA (laptop), NixOS 26.11 (Zokor), Linux 7.2.10 (x86_64).\n\nContext:"))))
    (testing "nothing known of it yet"
      (is (str/includes? (prompt/system-prompt desktop now) "an honest opinion when asked.\n\nContext:\n")))
    (testing "and what it remembers, last"
      (is (str/ends-with? (prompt/system-prompt desktop now {:memory ["Eu uso o Emacs."]})
                          "\n\nWhat you remember, asked to or learned from earlier conversations (follow what it says about how to answer):\n- Eu uso o Emacs.")))))

(deftest no-blank-lines-left
  (doseq [config [config/defaults with-hands (assoc config/defaults :place "desktop") (assoc with-hands :place "desktop")]
          known [{} {:machine zenbook} {:machine zenbook :written true :memory ["x"]}]]
    (is (not (str/includes? (prompt/system-prompt config now known) "\n\n\n")) (pr-str (:place config) known))))

(deftest custom-prompt
  (testing "with where sauron lives, and what it knows of its machine"
    (is (= "desktop: gregnix-s14: ASUS Zenbook S14 UX5406AA (laptop), NixOS 26.11 (Zokor), Linux 7.2.10 (x86_64); greg, hands"
           (prompt/system-prompt (assoc with-hands
                                        :place "desktop"
                                        :system-prompt "{{place}}: {{machine.about}}; {{machine.user}}{% if hands %}, hands{% endif %}")
                                 now {:machine zenbook}))))

  (testing "systemPrompt replaces the whole template, variables included"
    (is (= "Be sauron, in America/Sao_Paulo. It's Thursday, October 15, 2026, 09:05.\n\nAlways in rhymes."
           (prompt/system-prompt (assoc config/defaults
                                        :system-prompt "Be {{name}}, in {{timezone}}. It's {{now}}."
                                        :instructions "Always in rhymes.")
                                 now))))

  (testing "systemPromptFile, read on each turn"
    (let [file (str (fs/path (h/temp-dir) "prompt.md"))
          config (assoc config/defaults :system-prompt-file file)]
      (spit file "You are {{name}}.{% if location %} Home: {{location}}.{% endif %}")
      (is (= "You are sauron." (prompt/system-prompt config now)))
      (spit file "Hi, {{name}}.")
      (is (= "Hi, sauron." (prompt/system-prompt config now))))))

(deftest problems
  (is (nil? (prompt/problems config/defaults)))
  (is (nil? (prompt/problems (assoc config/defaults :place "desktop"))))
  (is (= ["systemPrompt: the template doesn't render: No closing tag found for :if"]
         (prompt/problems (assoc config/defaults :system-prompt "{% if name %}Hi")))))
