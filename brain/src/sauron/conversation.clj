(ns sauron.conversation
  "In-memory conversation histories, forgotten after a period of inactivity.")

(defn new-store []
  (atom {}))

(defn ^:private expired? [{:keys [updated-at]} now ttl-ms]
  (> (- now updated-at) ttl-ms))

(defn ^:private unexpired
  "`conversations` without those expired at `now`."
  [conversations now ttl-ms]
  (into {} (remove (fn [[_ c]] (expired? c now ttl-ms))) conversations))

(defn history
  "Messages of conversation `id`, or [] when unknown or expired."
  [store id now ttl-ms]
  (let [conversation (get @store id)]
    (if (and conversation (not (expired? conversation now ttl-ms)))
      (:messages conversation)
      [])))

(defn forget!
  "Drops the history of conversation `id`."
  [store id]
  (swap! store dissoc id))

(defn forget-all!
  "Drops every conversation's history."
  [store]
  (reset! store {}))

(defn forget-expired!
  "Drops the conversations expired at `now`: forgotten already, as their
  history goes (see `history`)."
  [store now ttl-ms]
  (swap! store unexpired now ttl-ms))

(defn trim
  "The `max-messages` most recent messages, starting at a user message (the
  APIs expect the conversation to start with the user)."
  [messages max-messages]
  (->> (take-last max-messages messages)
       (drop-while #(not= "user" (:role %)))
       vec))

(defn save!
  "Stores `messages` as the history of `id`, dropping expired conversations."
  [store id messages now {:keys [ttl-ms max-messages]}]
  (swap! store
         (fn [conversations]
           (-> (unexpired conversations now ttl-ms)
               (assoc id {:messages (trim messages max-messages)
                          :updated-at now})))))
