(ns sauron.place
  "Where sauron lives: its place, the `place` setting (\"home\", a home's
  assistant everyone there talks to; \"desktop\", its user's own computer),
  and what it knows of the machine it runs on, which it reads itself,
  sandboxed as it is: its name, its system and kernel, what hardware it is
  (as its firmware says, or its device tree), and who's at its screen (the
  seat's active session, as loginctl tells). Its prompts say so
  (sauron.prompt), and so does its status. What the sandbox hides (the
  memory, the CPU) its hands tell (sauron.machine's system_status)."
  (:require [babashka.fs :as fs]
            [babashka.process :as p]
            [clojure.string :as str]
            [sauron.log :as log]))

;; How long loginctl gets to answer.
(def ^:private loginctl-ms 3000)

(defn ^:private text
  "The text of file `path` under `root`, trimmed (and without the NULs the
  device tree ends its strings with), or nil when it can't be read or is
  blank."
  [root path]
  (try (not-empty (str/trim (str/replace (slurp (str (fs/path root path))) "\u0000" "")))
       (catch Exception _ nil)))

(defn ^:private unquoted
  "An os-release value as the shell reads it."
  [v]
  (if-let [[_ quote s] (re-matches #"([\"'])(.*)\1" v)]
    (cond-> s (= "\"" quote) (str/replace #"\\([\"\\$`])" "$1"))
    v))

(defn os-release
  "The fields of an os-release file, `s`: {\"NAME\" \"NixOS\" ...}."
  [s]
  (into {} (for [line (str/split-lines (or s ""))
                 :let [[_ k v] (re-matches #"\s*([A-Z0-9_]+)=(.*)" line)]
                 :when k]
             [k (unquoted (str/trim v))])))

(defn ^:private system
  "What the system is, as its os-release says: {:os \"NixOS 26.11 (Zokor)\"
  :distro \"nixos\"}."
  [root]
  (let [fields (os-release (or (text root "etc/os-release") (text root "usr/lib/os-release")))]
    {:os (or (get fields "PRETTY_NAME") (not-empty (str/join " " (keep fields ["NAME" "VERSION"]))))
     :distro (get fields "ID")}))

(defn ^:private hostname
  "The machine's name, as /etc/hostname has it (its first line that isn't a
  comment), else the kernel."
  [root]
  (some->> (or (text root "etc/hostname") (text root "proc/sys/kernel/hostname"))
           str/split-lines
           (map str/trim)
           (remove #(or (str/blank? %) (str/starts-with? % "#")))
           first))

(defn ^:private kernel
  "The kernel running and the CPU's architecture, as uname says them,
  from the runtime's properties (`property`): {:kernel \"Linux 7.2.10\"
  :arch \"x86_64\"}."
  [property]
  {:kernel (not-empty (str/join " " (remove str/blank? [(property "os.name") (property "os.version")])))
   :arch (let [arch (property "os.arch")] (get {"amd64" "x86_64" "arm64" "aarch64"} arch arch))})

;; What firmware says when its maker didn't fill it in.
(def ^:private placeholders
  #{"to be filled by o.e.m." "to be filled by oem" "system product name" "system manufacturer" "system version"
    "default string" "not applicable" "not specified" "not available" "none" "o.e.m." "oem" "unknown" "invalid"
    "type1productconfigid" "all series" "x.x" "0123456789" "1234567890" "n/a"})

(defn ^:private filled
  "`s`, unless it's blank or a placeholder."
  [s]
  (when-not (or (str/blank? s) (placeholders (str/lower-case s)))
    s))

;; Makers as people call them, rather than as their firmware does.
(def ^:private makers
  [[#"(?i)ASUSTeK\b.*" "ASUS"]
   [#"(?i)LENOVO" "Lenovo"]
   [#"(?i)Hewlett-Packard\b.*" "HP"]
   [#"(?i)Micro-Star\b.*" "MSI"]
   [#"(?i)Dell\b.*" "Dell"]])

(defn ^:private maker
  "How people call the maker its firmware names `vendor`: without its
  company's suffix (Inc., Co., Ltd...)."
  [vendor]
  (when-let [v (filled vendor)]
    (or (some (fn [[re short]] (when (re-matches re v) short)) makers)
        (str/replace v #"(?i),?\s+(inc\.?|corp\.?|corporation|co\.?,?\s*ltd\.?|ltd\.?|gmbh)$" ""))))

;; SMBIOS chassis types, as people call them.
(def ^:private chassis-kinds
  (merge (zipmap [8 9 10 14] (repeat "laptop"))
         (zipmap [3 4 5 6 7 13 15 16 24 35 36] (repeat "desktop"))
         (zipmap [17 23 28 29] (repeat "server"))
         {30 "tablet" 31 "convertible" 32 "detachable" 33 "embedded" 34 "embedded"}))

(defn hardware
  "What machine it is, as its firmware says (`dmi`: {:vendor :product
  :version :chassis-type}, as in /sys/class/dmi/id), else its device tree
  (`tree-model`): {:model \"ASUS Zenbook S14 UX5406AA\" :chassis \"laptop\"}.
  A Lenovo's name is its version: its product is a type number."
  [{:keys [vendor product version chassis-type]} tree-model]
  (let [made-by (maker vendor)
        product (or (when (= "Lenovo" made-by) (filled version)) (filled product))]
    {:model (cond
              (nil? product) (filled tree-model)
              (or (nil? made-by) (str/starts-with? (str/lower-case product) (str/lower-case made-by))) product
              :else (str made-by " " product))
     :chassis (some-> chassis-type parse-long chassis-kinds)}))

(defn session
  "Who's at the machine's screen, from what loginctl shows of the seat's
  active session (`shown`, its Key=Value lines): {:user :desktop :display},
  or nil when nobody is, or they're elsewhere (remote)."
  [shown]
  (let [props (into {} (keep #(when-let [[_ k v] (re-matches #"([A-Za-z]+)=(.*)" %)] [k (str/trim v)]))
                    (str/split-lines (or shown "")))]
    (when-let [user (when (not= "yes" (get props "Remote")) (not-empty (get props "Name")))]
      {:user user
       :desktop (not-empty (get props "Desktop"))
       :display (get {"wayland" "Wayland" "x11" "X11"} (get props "Type"))})))

(defn loginctl
  "What loginctl prints with `args`, or nil when it fails, or takes too long
  (without systemd, say)."
  [& args]
  (try
    (let [proc (p/process (into ["loginctl"] args) {:out :string :err :discard :in ""})
          done (deref proc loginctl-ms nil)]
      (when-not done
        (p/destroy-tree proc))
      (when (and done (zero? (:exit done)))
        (:out done)))
    (catch Exception _ nil)))

(defn ^:private screen-session
  "Who's at the machine's screen (see `session`), loginctl run through `run`."
  [run]
  (when-let [id (some-> (run "show-seat" "seat0" "-p" "ActiveSession" "--value") str/trim not-empty)]
    (session (run "show-session" id "-p" "Name" "-p" "Desktop" "-p" "Type" "-p" "Remote"))))

(defn facts
  "What sauron knows of the machine it runs on: {:hostname :os :distro
  :kernel :arch :model :chassis :user :desktop :display}, without what it
  can't tell. Read under `root` (\"/\"), loginctl run through `run`
  (`loginctl`), the runtime's properties through `property`."
  ([] (facts {}))
  ([{:keys [root run property] :or {root "/" run loginctl property #(System/getProperty %)}}]
   (let [dmi #(text root (str "sys/class/dmi/id/" %))]
     (into {} (filter (comp some? val))
           (merge {:hostname (hostname root)}
                  (system root)
                  (kernel property)
                  (hardware {:vendor (dmi "sys_vendor") :product (dmi "product_name")
                             :version (dmi "product_version") :chassis-type (dmi "chassis_type")}
                            (text root "sys/firmware/devicetree/base/model"))
                  (screen-session run))))))

(defn about
  "What the machine is, in a line, as far as sauron knows (its `facts`):
  \"gregnix-s14: ASUS Zenbook S14 UX5406AA (laptop), NixOS 26.11 (Zokor),
  Linux 7.2.10 (x86_64)\"; nil when it knows nothing of it."
  [{:keys [hostname model chassis os kernel arch]}]
  (let [made (if (and model chassis) (str model " (" chassis ")") (or model chassis))
        running (cond-> kernel (and kernel arch) (str " (" arch ")"))
        what (not-empty (str/join ", " (remove nil? [made os running])))]
    (not-empty (str/join ": " (remove nil? [hostname what])))))

(defn at-screen
  "Who's at the machine's screen, in a few words, as far as sauron knows
  (its `facts`): \"greg, in a Hyprland session (Wayland)\"; nil when it
  doesn't know of anyone."
  [{:keys [user desktop display]}]
  (when user
    (str user
         (when desktop (str ", in a " desktop " session"))
         (when display (str " (" display ")")))))

(defn refresh!
  "Reads the machine's facts again into `ctx`'s :machine, saying so in the
  log when they changed: sauron's server does, at start and every so often,
  as who's at its screen, or its system, once switched, may change."
  [{:keys [machine]}]
  (let [now (facts)
        [before] (reset-vals! machine now)]
    (when (not= before now)
      (log/info (str "the machine: " (or (about now) "unknown")
                     (some->> (at-screen now) (str "; at its screen: ")))))))
