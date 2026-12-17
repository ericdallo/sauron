(ns sauron.place-test
  (:require [babashka.fs :as fs]
            [clojure.test :refer [deftest is testing]]
            [sauron.place :as place]
            [sauron.test-helpers :as h]))

(defn ^:private machine!
  "A machine's files under a temp directory, `files` {path text}: its root."
  [files]
  (let [root (h/temp-dir)]
    (doseq [[path text] files]
      (fs/create-dirs (fs/parent (fs/path root path)))
      (spit (str (fs/path root path)) text))
    root))

(def ^:private linux
  {"os.name" "Linux" "os.version" "7.2.10" "os.arch" "amd64"})

(defn ^:private seat
  "loginctl, faked: the seat's active session is 1, showing `props`."
  [props]
  (fn [& args]
    (case (vec (take 2 args))
      ["show-seat" "seat0"] "1\n"
      ["show-session" "1"] props
      nil)))

(def ^:private zenbook
  {"etc/hostname" "# this machine\ngregnix-s14\n"
   "etc/os-release" (str "NAME=NixOS\nID=nixos\nVERSION=\"26.11 (Zokor)\"\n"
                         "PRETTY_NAME=\"NixOS 26.11 (Zokor)\"\nHOME_URL=\"https://nixos.org/\"\n")
   "sys/class/dmi/id/sys_vendor" "ASUSTeK COMPUTER INC.\n"
   "sys/class/dmi/id/product_name" "Zenbook S14 UX5406AA\n"
   "sys/class/dmi/id/product_version" "1.0       \n"
   "sys/class/dmi/id/chassis_type" "10\n"})

(deftest facts
  (testing "what it reads of its machine: name, system, kernel, hardware, who's at its screen"
    (is (= {:hostname "gregnix-s14"
            :os "NixOS 26.11 (Zokor)"
            :distro "nixos"
            :kernel "Linux 7.2.10"
            :arch "x86_64"
            :model "ASUS Zenbook S14 UX5406AA"
            :chassis "laptop"
            :user "greg"
            :desktop "Hyprland"
            :display "Wayland"}
           (place/facts {:root (machine! zenbook)
                         :property linux
                         :run (seat "Name=greg\nDesktop=Hyprland\nType=wayland\nRemote=no\n")}))))

  (testing "without what it can't tell: no files, no loginctl"
    (is (= {:kernel "Linux 7.2.10" :arch "x86_64"}
           (place/facts {:root (machine! {}) :property linux :run (constantly nil)}))))

  (testing "nobody at the screen"
    (let [run (fn [& args] (when (= "show-seat" (first args)) "\n"))]
      (is (nil? (:user (place/facts {:root (machine! zenbook) :property linux :run run}))))))

  (testing "the system's os-release where the distribution keeps it, named without PRETTY_NAME"
    (is (= {:os "Debian GNU/Linux 13 (trixie)" :distro "debian"}
           (select-keys (place/facts {:root (machine! {"usr/lib/os-release" "NAME='Debian GNU/Linux'\nID=debian\nVERSION=\"13 (trixie)\"\n"})
                                      :property linux :run (constantly nil)})
                        [:os :distro])))))

(deftest os-release
  (is (= {"NAME" "Fedora Linux" "VERSION_ID" "43" "PRETTY_NAME" "Fedora \"Linux\" 43 $X" "ID" "fedora"}
         (place/os-release (str "# a comment\n\nNAME=\"Fedora Linux\"\nVERSION_ID=43\n"
                                "PRETTY_NAME=\"Fedora \\\"Linux\\\" 43 \\$X\"\nID='fedora'\nnot a field\n")))))

(deftest hardware
  (testing "its maker as people call it, not repeated"
    (is (= {:model "ASUS Zenbook S14 UX5406AA" :chassis "laptop"}
           (place/hardware {:vendor "ASUSTeK COMPUTER INC." :product "Zenbook S14 UX5406AA" :chassis-type "10"} nil)))
    (is (= {:model "HP EliteBook 840 G8 Notebook PC" :chassis "laptop"}
           (place/hardware {:vendor "HP" :product "HP EliteBook 840 G8 Notebook PC" :chassis-type "9"} nil)))
    (is (= "Framework Laptop 13 (AMD Ryzen 7040Series)"
           (:model (place/hardware {:vendor "Framework" :product "Laptop 13 (AMD Ryzen 7040Series)"} nil))))
    (is (= "Gigabyte Technology B650M DS3H"
           (:model (place/hardware {:vendor "Gigabyte Technology Co., Ltd." :product "B650M DS3H"} nil)))))

  (testing "a Lenovo goes by its version, its product being a type number"
    (is (= {:model "Lenovo ThinkPad X1 Carbon Gen 10" :chassis "laptop"}
           (place/hardware {:vendor "LENOVO" :product "21CBCTO1WW" :version "ThinkPad X1 Carbon Gen 10"
                            :chassis-type "10"}
                           nil))))

  (testing "what makers leave unsaid, and the device tree when there's no firmware to say"
    (is (= {:model nil :chassis "desktop"}
           (place/hardware {:vendor "To Be Filled By O.E.M." :product "To Be Filled By O.E.M." :chassis-type "3"} nil)))
    (is (= {:model "Raspberry Pi 5 Model B Rev 1.0" :chassis nil}
           (place/hardware {} "Raspberry Pi 5 Model B Rev 1.0"))))

  (testing "kinds of machine"
    (doseq [[type kind] {"8" "laptop" "14" "laptop" "35" "desktop" "13" "desktop" "23" "server" "30" "tablet"
                         "31" "convertible" "2" nil "x" nil}]
      (is (= kind (:chassis (place/hardware {:chassis-type type} nil))) type))))

(deftest session
  (is (= {:user "sauron" :desktop nil :display "Wayland"} (place/session "Name=sauron\nDesktop=\nType=wayland\nRemote=no")))
  (is (= {:user "greg" :desktop "GNOME" :display "X11"} (place/session "Type=x11\nDesktop=GNOME\nName=greg")))
  (is (= {:user "greg" :desktop nil :display nil} (place/session "Name=greg\nType=tty")) "at a text console")
  (is (nil? (place/session "Name=greg\nType=tty\nRemote=yes")) "not at its screen")
  (is (nil? (place/session nil))))

(deftest in-a-line
  (let [facts {:hostname "gregnix-s14" :os "NixOS 26.11 (Zokor)" :kernel "Linux 7.2.10" :arch "x86_64"
               :model "ASUS Zenbook S14 UX5406AA" :chassis "laptop"
               :user "greg" :desktop "Hyprland" :display "Wayland"}]
    (is (= "gregnix-s14: ASUS Zenbook S14 UX5406AA (laptop), NixOS 26.11 (Zokor), Linux 7.2.10 (x86_64)"
           (place/about facts)))
    (is (= "greg, in a Hyprland session (Wayland)" (place/at-screen facts)))
    (testing "with what it knows"
      (is (= "sauronix: desktop, NixOS 26.11 (Zokor)" (place/about {:hostname "sauronix" :chassis "desktop" :os "NixOS 26.11 (Zokor)"})))
      (is (= "Linux 6.18.2 (aarch64)" (place/about {:kernel "Linux 6.18.2" :arch "aarch64"})))
      (is (= "sauron (Wayland)" (place/at-screen {:user "sauron" :display "Wayland"})))
      (is (nil? (place/about {})))
      (is (nil? (place/at-screen {:desktop "GNOME"}))))))

(deftest refresh!
  (let [ctx {:machine (atom nil)}]
    (with-redefs [place/facts (constantly {:hostname "sauronix"})]
      (place/refresh! ctx))
    (is (= {:hostname "sauronix"} @(:machine ctx)))))
