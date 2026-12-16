(ns sudox.validation
  "What's wrong with settings: checked at startup (sudox.main), and when the
  model changes them (sudox.settings)."
  (:require [sudox.config :as config]
            [sudox.prompt :as prompt]
            [sudox.provider :as provider]))

(defn problems
  "What's wrong with `config`, as messages naming the settings the way
  they're written: sudox's own, then, when those are fine, the provider's and
  the prompt's."
  [config]
  (or (not-empty (config/problems config))
      (vec (concat (provider/problems config) (prompt/problems config)))))
