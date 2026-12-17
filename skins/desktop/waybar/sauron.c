// sauron's eye on waybar: a cffi module (waybar's C ABI, version 2) drawing
// the frames sauron's desktop app (../app.js) sends it over a unix socket,
// in its CSS color, with the tooltip and CSS classes it sends; it tells the
// app where on the bar it is, and what was clicked. Without the app, its eye
// is closed (offline), and clicks go to waybar's on-click, if any.
//
// Lines from the app: `frame <svg>`, `tooltip <markup>` (newlines and
// backslashes escaped: \n, \\) and `class <names>`. To it: `at <x> <width>
// <screen>` and `click <left|middle|right> <x> <width> <screen>`, in the
// bar's logical pixels, <screen> being its screen's logical geometry (x y
// width height), left out when it can't tell: popups go there.
//
// Its config (waybar's): module_path; socket, the app's (by default
// $XDG_RUNTIME_DIR/sauron/desktop.sock); size, how high its eye's drawing is
// in px (24), a third wider than high, as the frames are; name, its CSS name
// (sauron); tooltip (true).

#include <gio/gio.h>
#include <gio/gunixsocketaddress.h>
#include <gtk/gtk.h>
#include <librsvg/rsvg.h>
#include <stdlib.h>
#include <string.h>

// waybar's cffi ABI (its resources/custom_modules/cffi_example/waybar_cffi_module.h, MIT).
typedef struct wbcffi_module wbcffi_module;
typedef struct {
  wbcffi_module *obj;
  const char *waybar_version;
  GtkContainer *(*get_root_widget)(wbcffi_module *obj);
  void (*queue_update)(wbcffi_module *);
} wbcffi_init_info;
typedef struct {
  const char *key;
  const char *value;
} wbcffi_config_entry;

extern const size_t wbcffi_version;
const size_t wbcffi_version = 2;
void *wbcffi_init(const wbcffi_init_info *info, const wbcffi_config_entry *entries, size_t n);
void wbcffi_deinit(void *instance);

// Asleep: what it shows without the app (eye.js's offline pose).
static const char OFFLINE[] =
    "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-100 -75 200 150\"><defs><clipPath id=\"a\"><path "
    "d=\"M-84 0C-52-54 52-54 84 0C52 54-52 54-84 0Z\"/></clipPath><clipPath id=\"p\"><path d=\"M-91.7 "
    "-4.6C-79.6 -25 -58.8 -38.2 -35.8 -44.7C-12.7 -51.1 12.7 -51.1 35.8 -44.7C58.8 -38.2 79.6 -25 91.7 -4.6A9 "
    "9 0 0 1 91.7 4.6C79.6 25 58.8 38.2 35.8 44.7C12.7 51.1 -12.7 51.1 -35.8 44.7C-58.8 38.2 -79.6 25 -91.7 "
    "4.6A9 9 0 0 1 -91.7 -4.6Z\"/></clipPath><clipPath id=\"e\"><path d=\"M-89.3 -3.2C-77.7 -22.9 -57.5 -35.6 "
    "-35 -42C-12.5 -48.3 12.5 -48.3 35 -42C57.5 -35.6 77.7 -22.9 89.3 -3.2A6.2 6.2 0 0 1 89.3 3.2C77.7 22.9 "
    "57.5 35.6 35 42C12.5 48.3 -12.5 48.3 -35 42C-57.5 35.6 -77.7 22.9 -89.3 3.2A6.2 6.2 0 0 1 -89.3 -3.2Z\"/>"
    "</clipPath><mask id=\"m\" maskUnits=\"userSpaceOnUse\" x=\"-300\" y=\"-300\" width=\"600\" height=\"600\">"
    "<rect x=\"-300\" y=\"-300\" width=\"600\" height=\"600\" fill=\"#fff\"/><g clip-path=\"url(#p)\"><g "
    "transform=\"translate(0 46)\"><g><path d=\"M-100 -260H100V-22Q0 -80 -100 -22Z\"/></g></g><g "
    "transform=\"translate(0 0)\"><path d=\"M-100 280H100V74Q0 26 -100 74Z\"/></g></g></mask></defs><g><g><g>"
    "<g opacity=\"0.55\" fill=\"currentColor\" stroke=\"currentColor\"><g mask=\"url(#m)\"><path d=\"M-84 "
    "0C-52-54 52-54 84 0C52 54-52 54-84 0Z\" fill=\"none\" stroke-width=\"13\" stroke-linejoin=\"round\"/></g>"
    "<g clip-path=\"url(#e)\" fill=\"none\" stroke-width=\"13\" stroke-linecap=\"round\"><g "
    "transform=\"translate(0 0)\"><path d=\"M-100 74Q0 26 100 74\"/></g></g></g></g></g></g></svg>";

// How long it waits before trying the app's socket again.
#define RETRY_S 2

typedef struct {
  // Async calls under way hold it too: it's freed once the last is over.
  int refs;
  gboolean gone;
  GtkWidget *events;
  GtkWidget *box;
  GtkWidget *area;
  char *socket;
  int size;
  gboolean tooltips;
  // The last frame, or NULL: offline. Parsed in `ink` when drawn.
  char *frame;
  RsvgHandle *drawn;
  GdkRGBA ink;
  char **classes;
  GCancellable *cancel;
  GSocketClient *client;
  GSocketConnection *conn;
  GDataInputStream *in;
  guint retry;
  int x;
  int width;
} Eye;

static void connect_now(Eye *eye);

// Its widgets, which waybar owns: their pointers go NULL once they're gone.
static void watch(GtkWidget **widget) {
  g_object_add_weak_pointer(G_OBJECT(*widget), (gpointer *)widget);
}

static void unwatch(GtkWidget **widget) {
  if (*widget) g_object_remove_weak_pointer(G_OBJECT(*widget), (gpointer *)widget);
}

static void unref(Eye *eye) {
  if (--eye->refs > 0) return;
  unwatch(&eye->events);
  unwatch(&eye->box);
  unwatch(&eye->area);
  g_clear_object(&eye->in);
  g_clear_object(&eye->conn);
  g_clear_object(&eye->client);
  g_clear_object(&eye->cancel);
  g_clear_object(&eye->drawn);
  g_free(eye->frame);
  g_free(eye->socket);
  g_strfreev(eye->classes);
  g_free(eye);
}

// A config value, JSON in ABI 2, as plain text: a string without its quotes
// and escapes, anything else as it is.
static char *config_text(const char *json) {
  char *v = g_strstrip(g_strdup(json ? json : ""));
  size_t len = strlen(v);
  if (len < 2 || v[0] != '"' || v[len - 1] != '"') return v;
  GString *out = g_string_new(NULL);
  for (size_t i = 1; i < len - 1; i++) {
    if (v[i] != '\\' || i + 1 >= len - 1) {
      g_string_append_c(out, v[i]);
      continue;
    }
    char e = v[++i];
    if (e == 'n') g_string_append_c(out, '\n');
    else if (e == 't') g_string_append_c(out, '\t');
    else if (e == 'u' && i + 4 < len - 1) {
      char hex[5] = {v[i + 1], v[i + 2], v[i + 3], v[i + 4], 0};
      g_string_append_unichar(out, (gunichar)strtol(hex, NULL, 16));
      i += 4;
    } else g_string_append_c(out, e);
  }
  g_free(v);
  return g_string_free(out, FALSE);
}

// A tooltip's line as the app escapes it: \n a newline, \\ a backslash.
static char *unescape(const char *s) {
  GString *out = g_string_new(NULL);
  for (; *s; s++) {
    if (*s == '\\' && s[1]) {
      s++;
      g_string_append_c(out, *s == 'n' ? '\n' : *s);
    } else g_string_append_c(out, *s);
  }
  return g_string_free(out, FALSE);
}

// Tells the app `msg`, unless it would wait: never holding the bar up.
static void tell(Eye *eye, const char *msg) {
  if (!eye->conn) return;
  GOutputStream *out = g_io_stream_get_output_stream(G_IO_STREAM(eye->conn));
  g_pollable_output_stream_write_nonblocking(G_POLLABLE_OUTPUT_STREAM(out), msg, strlen(msg), NULL, NULL);
}

// Where it is on its bar now, once it's there: whether it knows.
static gboolean where(Eye *eye) {
  int y = 0;
  if (!eye->events || !gtk_widget_get_realized(eye->events)) return FALSE;
  if (!gtk_widget_translate_coordinates(eye->events, gtk_widget_get_toplevel(eye->events), 0, 0, &eye->x, &y))
    return FALSE;
  eye->width = gtk_widget_get_allocated_width(eye->events);
  return TRUE;
}

// Its screen's logical geometry, " x y width height" in `out`, or nothing when
// it can't tell.
static void screen_of(Eye *eye, char *out, size_t size) {
  out[0] = '\0';
  GdkWindow *window = eye->events ? gtk_widget_get_window(eye->events) : NULL;
  GdkMonitor *monitor = window ? gdk_display_get_monitor_at_window(gtk_widget_get_display(eye->events), window) : NULL;
  if (!monitor) return;
  GdkRectangle g;
  gdk_monitor_get_geometry(monitor, &g);
  g_snprintf(out, size, " %d %d %d %d", g.x, g.y, g.width, g.height);
}

static void tell_where(Eye *eye) {
  char msg[128];
  char screen[64];
  if (!where(eye)) return;
  screen_of(eye, screen, sizeof screen);
  g_snprintf(msg, sizeof msg, "at %d %d%s\n", eye->x, eye->width, screen);
  tell(eye, msg);
}

static void set_classes(Eye *eye, const char *names) {
  GtkStyleContext *ctx = gtk_widget_get_style_context(eye->box);
  for (char **c = eye->classes; c && *c; c++) gtk_style_context_remove_class(ctx, *c);
  g_strfreev(eye->classes);
  eye->classes = g_strsplit_set(names, " ", -1);
  for (char **c = eye->classes; *c; c++)
    if (**c) gtk_style_context_add_class(ctx, *c);
  gtk_widget_queue_draw(eye->area);
}

static void set_tooltip(Eye *eye, const char *markup) {
  if (eye->tooltips) gtk_widget_set_tooltip_markup(eye->box, markup && *markup ? markup : NULL);
}

// Without the app: its eye closed. What sauron is called, the app says.
static void asleep(Eye *eye) {
  g_clear_pointer(&eye->frame, g_free);
  g_clear_object(&eye->drawn);
  set_classes(eye, "offline");
  set_tooltip(eye, "sauron-desktop isn't running");
}

static void disconnect(Eye *eye) {
  if (eye->conn) g_io_stream_close(G_IO_STREAM(eye->conn), NULL, NULL);
  g_clear_object(&eye->in);
  g_clear_object(&eye->conn);
  asleep(eye);
}

static gboolean retry_now(gpointer data) {
  Eye *eye = data;
  eye->retry = 0;
  connect_now(eye);
  return G_SOURCE_REMOVE;
}

static void retry_later(Eye *eye) {
  if (!eye->retry) eye->retry = g_timeout_add_seconds(RETRY_S, retry_now, eye);
}

static void handle(Eye *eye, const char *line) {
  if (g_str_has_prefix(line, "frame ")) {
    g_free(eye->frame);
    eye->frame = g_strdup(line + 6);
    g_clear_object(&eye->drawn);
    gtk_widget_queue_draw(eye->area);
  } else if (g_str_has_prefix(line, "tooltip ")) {
    char *markup = unescape(line + 8);
    set_tooltip(eye, markup);
    g_free(markup);
  } else if (g_str_has_prefix(line, "class ")) {
    set_classes(eye, line + 6);
  }
}

static void read_next(Eye *eye);

static void on_line(GObject *src, GAsyncResult *res, gpointer data) {
  Eye *eye = data;
  GError *err = NULL;
  char *line = g_data_input_stream_read_line_finish_utf8(G_DATA_INPUT_STREAM(src), res, NULL, &err);
  g_clear_error(&err);
  if (eye->gone) {
    g_free(line);
  } else if (!line) {
    // Gone, or what it said made no sense.
    disconnect(eye);
    retry_later(eye);
  } else {
    handle(eye, line);
    g_free(line);
    read_next(eye);
  }
  unref(eye);
}

static void read_next(Eye *eye) {
  eye->refs++;
  g_data_input_stream_read_line_async(eye->in, G_PRIORITY_DEFAULT, eye->cancel, on_line, eye);
}

static void on_connected(GObject *src, GAsyncResult *res, gpointer data) {
  Eye *eye = data;
  GSocketConnection *conn = g_socket_client_connect_finish(G_SOCKET_CLIENT(src), res, NULL);
  if (eye->gone) {
    g_clear_object(&conn);
  } else if (!conn) {
    retry_later(eye);
  } else {
    eye->conn = conn;
    eye->in = g_data_input_stream_new(g_io_stream_get_input_stream(G_IO_STREAM(conn)));
    g_data_input_stream_set_newline_type(eye->in, G_DATA_STREAM_NEWLINE_TYPE_LF);
    tell_where(eye);
    read_next(eye);
  }
  unref(eye);
}

static void connect_now(Eye *eye) {
  GSocketAddress *address = g_unix_socket_address_new(eye->socket);
  eye->refs++;
  g_socket_client_connect_async(eye->client, G_SOCKET_CONNECTABLE(address), eye->cancel, on_connected, eye);
  g_object_unref(address);
}

// The frame, in `ink`: its root says the color it draws with, its alpha with
// a point whatever the locale (GTK sets LC_NUMERIC: a comma in pt_BR, which
// librsvg takes for no color, black).
static RsvgHandle *parse(const char *svg, const GdkRGBA *ink) {
  if (!g_str_has_prefix(svg, "<svg")) return NULL;
  char alpha[G_ASCII_DTOSTR_BUF_SIZE];
  g_ascii_formatd(alpha, sizeof alpha, "%.3f", ink->alpha);
  char *colored = g_strdup_printf("<svg color=\"rgba(%d,%d,%d,%s)\"%s", (int)(ink->red * 255 + 0.5),
                                  (int)(ink->green * 255 + 0.5), (int)(ink->blue * 255 + 0.5), alpha, svg + 4);
  RsvgHandle *handle = rsvg_handle_new_from_data((const guint8 *)colored, strlen(colored), NULL);
  g_free(colored);
  return handle;
}

static gboolean draw(GtkWidget *area, cairo_t *cr, gpointer data) {
  Eye *eye = data;
  GtkStyleContext *ctx = gtk_widget_get_style_context(area);
  GdkRGBA ink;
  gtk_style_context_get_color(ctx, gtk_style_context_get_state(ctx), &ink);
  if (!eye->drawn || !gdk_rgba_equal(&ink, &eye->ink)) {
    g_clear_object(&eye->drawn);
    eye->ink = ink;
    eye->drawn = parse(eye->frame ? eye->frame : OFFLINE, &ink);
  }
  if (!eye->drawn) return FALSE;
  // The whole drawing: the frame fits in it, centered, as wide as it is.
  RsvgRectangle viewport = {0, 0, gtk_widget_get_allocated_width(area), gtk_widget_get_allocated_height(area)};
  rsvg_handle_render_document(eye->drawn, cr, &viewport, NULL);
  return FALSE;
}

// Moved, or drawn for the first time: the app hears where it is now.
static gboolean moved(GtkWidget *events, cairo_t *cr, gpointer data) {
  (void)events;
  (void)cr;
  Eye *eye = data;
  int x = eye->x;
  int width = eye->width;
  if (where(eye) && (x != eye->x || width != eye->width)) tell_where(eye);
  return FALSE;
}

static gboolean pressed(GtkWidget *events, GdkEventButton *e, gpointer data) {
  (void)events;
  Eye *eye = data;
  if (!eye->conn || e->type != GDK_BUTTON_PRESS) return FALSE;
  const char *which = e->button == 1 ? "left" : e->button == 2 ? "middle" : e->button == 3 ? "right" : NULL;
  if (!which) return FALSE;
  char msg[160];
  char screen[64];
  where(eye);
  screen_of(eye, screen, sizeof screen);
  g_snprintf(msg, sizeof msg, "click %s %d %d%s\n", which, eye->x, eye->width, screen);
  tell(eye, msg);
  return TRUE;
}

void *wbcffi_init(const wbcffi_init_info *info, const wbcffi_config_entry *entries, size_t n) {
  Eye *eye = g_new0(Eye, 1);
  eye->refs = 1;
  eye->size = 24;
  eye->tooltips = TRUE;
  char *name = g_strdup("sauron");
  for (size_t i = 0; i < n; i++) {
    char *value = config_text(entries[i].value);
    if (!g_strcmp0(entries[i].key, "socket")) {
      g_free(eye->socket);
      eye->socket = g_strdup(value);
    } else if (!g_strcmp0(entries[i].key, "size")) {
      eye->size = CLAMP(atoi(value), 8, 256);
    } else if (!g_strcmp0(entries[i].key, "name")) {
      g_free(name);
      name = g_strdup(value);
    } else if (!g_strcmp0(entries[i].key, "tooltip")) {
      eye->tooltips = g_strcmp0(value, "false") != 0;
    }
    g_free(value);
  }
  if (!eye->socket) eye->socket = g_build_filename(g_get_user_runtime_dir(), "sauron", "desktop.sock", NULL);

  // Clicks land on its own event box first: waybar's, around it, runs on-click.
  eye->events = gtk_event_box_new();
  gtk_event_box_set_visible_window(GTK_EVENT_BOX(eye->events), FALSE);
  eye->box = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 0);
  gtk_widget_set_name(eye->box, name);
  gtk_style_context_add_class(gtk_widget_get_style_context(eye->box), "module");
  eye->area = gtk_drawing_area_new();
  gtk_widget_set_size_request(eye->area, eye->size * 4 / 3, eye->size);
  gtk_widget_set_valign(eye->area, GTK_ALIGN_CENTER);
  gtk_box_pack_start(GTK_BOX(eye->box), eye->area, FALSE, FALSE, 0);
  gtk_container_add(GTK_CONTAINER(eye->events), eye->box);
  gtk_container_add(info->get_root_widget(info->obj), eye->events);
  g_signal_connect(eye->area, "draw", G_CALLBACK(draw), eye);
  g_signal_connect(eye->events, "draw", G_CALLBACK(moved), eye);
  g_signal_connect(eye->events, "button-press-event", G_CALLBACK(pressed), eye);
  gtk_widget_show_all(eye->events);
  watch(&eye->events);
  watch(&eye->box);
  watch(&eye->area);
  g_free(name);

  eye->cancel = g_cancellable_new();
  eye->client = g_socket_client_new();
  asleep(eye);
  connect_now(eye);
  return eye;
}

void wbcffi_deinit(void *instance) {
  Eye *eye = instance;
  eye->gone = TRUE;
  if (eye->retry) g_source_remove(eye->retry);
  eye->retry = 0;
  if (eye->area) g_signal_handlers_disconnect_by_data(eye->area, eye);
  if (eye->events) g_signal_handlers_disconnect_by_data(eye->events, eye);
  g_cancellable_cancel(eye->cancel);
  if (eye->conn) g_io_stream_close(G_IO_STREAM(eye->conn), NULL, NULL);
  unref(eye);
}
