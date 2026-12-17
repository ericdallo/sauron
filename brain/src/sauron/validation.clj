(ns sauron.validation
  "What's wrong with settings: checked at startup (sauron.main), and when the
  model changes them (sauron.settings)."
  (:require [sauron.config :as config]
            [sauron.prompt :as prompt]
            [sauron.provider :as provider]))

(defn problems
  "What's wrong with `config`, as messages naming the settings the way
  they're written: sauron's own, then, when those are fine, the provider's and
  the prompt's."
  [config]
  (or (not-empty (config/problems config))
      (vec (concat (provider/problems config) (prompt/problems config)))))
