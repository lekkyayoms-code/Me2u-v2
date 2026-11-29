(async function () {
  var $ = UI.$;

  function show(id) {
    ["loading", "problem", "preview"].forEach(function (x) {
      $("#" + x).hidden = x !== id;
    });
  }

  function fail(title, message) {
    $("#pTitle").textContent = title;
    $("#pText").textContent = message;
    show("problem");
  }

  async function load() {
    show("loading");

    try {
      var sessionResult = await sb.auth.getSession();
      if (sessionResult.error) throw sessionResult.error;

      var session = sessionResult.data && sessionResult.data.session;
      if (!session) {
        location.replace("/index.html");
        return;
      }

      var result = await sb.from("profiles")
        .select("id,slug")
        .eq("id", session.user.id)
        .single();

      if (result.error || !result.data) {
        throw result.error || new Error("Profile not found.");
      }

      var response = await sb.rpc("get_public_profile", {
        p_slug: result.data.slug
      });

      if (response.error) throw response.error;

      var data = response.data;
      if (Array.isArray(data)) data = data[0];

      if (!data || typeof data.display_name !== "string") {
        throw new Error("Public profile not found.");
      }

      var card = $("#profileCard");
      var classes = ["theme", "border", "decoration", "effect"]
        .map(function (key) {
          var value = data[key];
          return typeof value === "string" && /^[a-z]+:[a-z]+$/.test(value)
            ? "lk-" + value.replace(":", "-")
            : "";
        }).filter(Boolean);

      card.className = "card pub-card " + classes.join(" ");

      $("#who").textContent = "Send " + data.display_name + " a message";
      $("#prompt").textContent = data.prompt || "";

      UI.setAvatar($("#av"), data.display_name, Backend.avatarUrlOf(data));

      if (typeof data.badge_name === "string" && data.badge_name) {
        card.appendChild(
          UI.el("span", { class: "badge-pill" }, [
            UI.icon("medal"),
            data.badge_name
          ])
        );
      }

      var status = $("#status");
      status.className = "pill " + (data.accepting ? "on" : "off");
      status.textContent = data.accepting
        ? "Accepting messages"
        : "Not accepting messages";

      document.title = data.display_name + " | Profile Preview | ME2U";
      show("preview");

    } catch (error) {
      console.error("[ME2U] preview failed:", error);
      fail(
        "Couldn't load your profile preview",
        "Check your connection and try again. Your profile has not been changed."
      );
    }
  }

  $("#retry").onclick = load;

  sb.auth.onAuthStateChange(function (event) {
    if (event === "SIGNED_OUT") location.replace("/index.html");
  });

  await load();
})();
