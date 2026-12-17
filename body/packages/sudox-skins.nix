{ lib
, stdenv
, gjs
, glib
, gtk4
, libgudev
, webkitgtk_6_0
, libsoup_3
, gtk4-layer-shell
, gtk3
, librsvg
, pkg-config
, gobject-introspection
, wrapGAppsHook4
, makeWrapper
, nodejs-slim
, shellcheck
, inter
, jetbrains-mono
, wlr-randr
}:

stdenv.mkDerivation {
  pname = "sudox-skins";
  version = "0.1.0";

  src = lib.fileset.toSource {
    root = ../../skins;
    fileset = lib.fileset.unions [
      ../../skins/package.json
      ../../skins/shared
      ../../skins/station
      ../../skins/desktop
      ../../skins/test
    ];
  };

  nativeBuildInputs = [ gobject-introspection wrapGAppsHook4 makeWrapper pkg-config ];
  # The windows' libraries, whose typelibs the wrapper points gjs at. GNOME
  # has them already. libgudev: to hear when the GPU was reset. libsoup and
  # gtk4-layer-shell: the desktop's app, asking sudox and showing its popups
  # under the bar. GTK 3 and librsvg: the waybar plugin, in waybar's GTK 3.
  buildInputs = [ gjs glib gtk4 libgudev webkitgtk_6_0 libsoup_3 gtk4-layer-shell gtk3 librsvg ];

  # sudox's eye on waybar (desktop/waybar/sudox.c), a cffi module.
  buildPhase = ''
    runHook preBuild
    $CC -shared -fPIC -O2 -Wall -Wextra -Werror -o sudox-waybar.so desktop/waybar/sudox.c \
      $(pkg-config --cflags --libs gtk+-3.0 librsvg-2.0 gio-unix-2.0)
    runHook postBuild
  '';

  # What the pages show (view.js), without a browser; and rofi's script.
  nativeCheckInputs = [ nodejs-slim shellcheck ];
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    node --test
    shellcheck desktop/rofi.sh
    runHook postCheck
  '';

  # The pages and their fonts, which sudox serves (share/sudox-skins, see
  # services.sudox.skins), the apps showing them (lib/sudox-skins, with what
  # they share), and the waybar plugin.
  installPhase = ''
    runHook preInstall
    web=$out/share/sudox-skins
    apps=$out/lib/sudox-skins
    mkdir -p $web/{shared,station,desktop} $apps/{shared,station,desktop}
    cp shared/*.js shared/*.css $web/shared/
    cp station/index.html station/station.css station/station.js $web/station/
    cp desktop/{index.html,desktop.css,desktop.js,markdown.js,show.js,tooltip.js} $web/desktop/
    cp shared/*.js $apps/shared/
    cp station/kiosk.js $apps/station/
    cp desktop/{app,act,bar,eye,notify,popups,sudox,tooltip}.js $apps/desktop/
    install -Dm755 sudox-waybar.so $out/lib/waybar/sudox.so
    mkdir -p $out/bin
    substitute desktop/rofi.sh $out/bin/sudox-rofi --replace-fail @desktop@ $out/bin/sudox-desktop
    chmod +x $out/bin/sudox-rofi
    fonts=$web/shared/fonts
    mkdir -p $fonts
    cp ${inter}/share/fonts/truetype/InterVariable.ttf $fonts/Inter.ttf
    cp ${jetbrains-mono}/share/fonts/truetype/JetBrainsMono-{Light,Regular}.ttf $fonts/
    runHook postInstall
  '';

  # wlr-randr: to turn the screen off and on with wlroots compositors, like
  # cage (GNOME has its own way).
  dontWrapGApps = true;
  # gtk4-layer-shell has to load before libwayland: LD_PRELOAD.
  postFixup = ''
    makeWrapper ${gjs}/bin/gjs $out/bin/sudox-station \
      "''${gappsWrapperArgs[@]}" \
      --prefix PATH : ${lib.makeBinPath [ wlr-randr ]} \
      --add-flags "-m $out/lib/sudox-skins/station/kiosk.js"
    makeWrapper ${gjs}/bin/gjs $out/bin/sudox-desktop \
      "''${gappsWrapperArgs[@]}" \
      --prefix LD_PRELOAD : ${gtk4-layer-shell}/lib/libgtk4-layer-shell.so \
      --add-flags "-m $out/lib/sudox-skins/desktop/app.js"
  '';

  meta = {
    description = "sudox's skins: pages showing what sudox is up to, and the windows showing them";
    license = lib.licenses.asl20;
    mainProgram = "sudox-station";
    platforms = lib.platforms.linux;
  };
}
