{ lib
, stdenv
, gjs
, glib
, gtk4
, libgudev
, webkitgtk_6_0
, gtk3
, librsvg
, pkg-config
, gobject-introspection
, wrapGAppsHook4
, makeWrapper
, nodejs-slim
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
  # has them already. libgudev: to hear when the GPU was reset. GTK 3 and
  # librsvg: for the waybar plugin, in waybar's own GTK 3.
  buildInputs = [ gjs glib gtk4 libgudev webkitgtk_6_0 gtk3 librsvg ];

  # sudox's eye on waybar (desktop/waybar/sudox.c), a cffi module.
  buildPhase = ''
    runHook preBuild
    $CC -shared -fPIC -O2 -Wall -Wextra -Werror -o sudox-waybar.so desktop/waybar/sudox.c \
      $(pkg-config --cflags --libs gtk+-3.0 librsvg-2.0 gio-unix-2.0)
    runHook postBuild
  '';

  # What the pages show (view.js), without a browser.
  nativeCheckInputs = [ nodejs-slim ];
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    node --test
    runHook postCheck
  '';

  # The pages and their fonts, which sudox serves (share/sudox-skins, see
  # services.sudox.skins), and the windows showing them (lib/sudox-skins).
  installPhase = ''
    runHook preInstall
    web=$out/share/sudox-skins
    mkdir -p $web/shared $web/station $out/lib/sudox-skins
    cp shared/*.js shared/*.css $web/shared/
    cp station/index.html station/station.css station/station.js $web/station/
    cp station/kiosk.js $out/lib/sudox-skins/
    install -Dm755 sudox-waybar.so $out/lib/waybar/sudox.so
    fonts=$web/shared/fonts
    mkdir -p $fonts
    cp ${inter}/share/fonts/truetype/InterVariable.ttf $fonts/Inter.ttf
    cp ${jetbrains-mono}/share/fonts/truetype/JetBrainsMono-{Light,Regular}.ttf $fonts/
    runHook postInstall
  '';

  # wlr-randr: to turn the screen off and on with wlroots compositors, like
  # cage (GNOME has its own way).
  dontWrapGApps = true;
  postFixup = ''
    makeWrapper ${gjs}/bin/gjs $out/bin/sudox-station \
      "''${gappsWrapperArgs[@]}" \
      --prefix PATH : ${lib.makeBinPath [ wlr-randr ]} \
      --add-flags "-m $out/lib/sudox-skins/kiosk.js"
  '';

  meta = {
    description = "sudox's skins: pages showing what sudox is up to, and the windows showing them";
    license = lib.licenses.asl20;
    mainProgram = "sudox-station";
    platforms = lib.platforms.linux;
  };
}
