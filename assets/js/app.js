const sbClient = window.sbClient;

if (!sbClient) {
    throw new Error("IKTV+: Supabase no está inicializado.");
}

let currentUser = null;
let allMedia = [];
let currentFilter = "Todo";

const BUCKET = "iktv-media";

const $ = id => document.getElementById(id);


async function login() {
  const email = $("email").value.trim();
  const password = $("password").value;
  const message = $("loginMessage");

  if (!email || !password) {
    message.textContent = "Introduce tus datos.";
    return;
  }

  message.textContent = "Conectando...";

  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(
      "Tiempo de espera agotado. Comprueba Supabase."
    )), 12000);
  });

  try {
    const request = sbClient.auth.signInWithPassword({
      email,
      password
    });

    const { data, error } = await Promise.race([
      request,
      timeout
    ]);

    if (error) {
      message.textContent = error.message;
      return;
    }

    currentUser = data.user;
    message.textContent = "Acceso correcto.";

    await startApp();

  } catch (error) {
    message.textContent = error.message;
    console.error("IKTV+ LOGIN:", error);
  }
}


// INITIALIZATION

async function startApp() {
  const { data } = await sbClient.auth.getUser();

  if (!data.user) return;

  currentUser = data.user;

  $("loginScreen").classList.add("hidden");
  $("app").classList.remove("hidden");

  await loadMedia();
}

async function checkSession() {
  const { data } = await sbClient.auth.getSession();

  if (data.session) {
    await startApp();
  }
}

checkSession();

// CATALOG

async function loadMedia() {
  $("mediaGrid").innerHTML = "<p>Cargando contenido...</p>";

  const { data, error } = await sbClient
    .from("media")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    $("mediaGrid").textContent = "Error cargando el catálogo.";
    return;
  }

  allMedia = data || [];
  renderMedia();
}

function renderMedia() {
  const query = $("search").value.toLowerCase();

  const filtered = allMedia.filter(item => {
    const matchesCategory =
      currentFilter === "Todo" ||
      item.category === currentFilter;

    const matchesSearch =
      item.title.toLowerCase().includes(query);

    return matchesCategory && matchesSearch;
  });

  if (!filtered.length) {
    $("mediaGrid").innerHTML =
      "<p>No hay contenido en esta sección todavía.</p>";
    return;
  }

  $("mediaGrid").innerHTML = "";

  filtered.forEach(item => {
    const card = document.createElement("article");
    card.className = "media-card";

    const img = document.createElement("img");
    img.src = item.poster_url || "";
    img.alt = item.title;
    img.loading = "lazy";
    img.onerror = () => {
      img.src = "https://placehold.co/400x600/18243a/ffffff?text=IKTV%2B";
    };

    const info = document.createElement("div");
    info.className = "media-info";

    const category = document.createElement("p");
    category.className = "category";
    category.textContent = item.category;

    const title = document.createElement("h3");
    title.textContent = item.title;

    const description = document.createElement("p");
    description.textContent = item.description || "Contenido personal";

    info.append(category, title, description);
    card.append(img, info);

    card.addEventListener("click", () => playMedia(item));

    $("mediaGrid").appendChild(card);
  });
}

// FILTERS

function filterMedia(category) {
  currentFilter = category;

  $("sectionTitle").textContent =
    category === "Todo" ? "Todo el catálogo" : category;

  document.querySelectorAll("nav a").forEach(link => {
    link.classList.toggle(
      "active",
      link.dataset.filter === category
    );
  });

  renderMedia();
}

document.querySelectorAll("nav a").forEach(link => {
  link.addEventListener("click", event => {
    event.preventDefault();
    filterMedia(link.dataset.filter);
  });
});

$("search").addEventListener("input", renderMedia);

function showCatalog() {
  $("catalog").scrollIntoView({ behavior: "smooth" });
  filterMedia("Todo");
}

// ADD CONTENT

function openAdd() {
  $("addModal").classList.remove("hidden");
}

function closeAdd() {
  $("addModal").classList.add("hidden");
}

$("addForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const title = $("mediaTitle").value.trim();
  const category = $("mediaCategory").value;
  const description = $("mediaDescription").value.trim();
  const poster = $("mediaPoster").value.trim();
  const url = $("mediaURL").value.trim();
  const file = $("mediaFile").files[0];

  $("addMessage").textContent = "Guardando...";

  let storagePath = "";
  let playbackURL = url;

  if (file) {
    if (file.size > 50 * 1024 * 1024) {
      $("addMessage").textContent =
        "El archivo supera el límite de 50 MB.";
      return;
    }

    if (!["video/mp4", "video/webm"].includes(file.type)) {
      $("addMessage").textContent =
        "Formato no admitido. Usa MP4 o WebM.";
      return;
    }

    storagePath =
      currentUser.id + "/" + crypto.randomUUID() + "-" +
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_");

    const { error: uploadError } = await sbClient.storage
      .from(BUCKET)
      .upload(storagePath, file, {
        contentType: file.type,
        upsert: false
      });

    if (uploadError) {
      $("addMessage").textContent =
        "Error subiendo el vídeo: " + uploadError.message;
      return;
    }
  }

  if (!file && !url) {
    $("addMessage").textContent =
      "Introduce un enlace o selecciona un vídeo.";
    return;
  }

  const { error } = await sbClient.from("media").insert({
    owner_id: currentUser.id,
    title,
    category,
    description,
    poster_url: poster,
    playback_url: playbackURL,
    storage_path: storagePath
  });

  if (error) {
    if (storagePath) {
      await sbClient.storage.from(BUCKET).remove([storagePath]);
    }

    $("addMessage").textContent =
      "Error guardando: " + error.message;
    return;
  }

  $("addMessage").textContent = "Contenido añadido correctamente.";

  $("addForm").reset();

  await loadMedia();

  setTimeout(closeAdd, 900);
});

// VIDEO PLAYER

async function playMedia(item) {
  let videoURL = item.playback_url;

  if (item.storage_path) {
    const { data, error } = await sbClient.storage
      .from(BUCKET)
      .createSignedUrl(item.storage_path, 3600);

    if (error) {
      alert("No se pudo abrir el vídeo.");
      return;
    }

    videoURL = data.signedUrl;
  }

  if (!videoURL) {
    alert("Este contenido no tiene un vídeo configurado.");
    return;
  }

  const video = $("videoPlayer");

  video.pause();
  video.removeAttribute("src");

  $("playerTitle").textContent = item.title;
  $("playerDescription").textContent = item.description || "";

  video.src = videoURL;

  $("playerModal").classList.remove("hidden");

  video.load();
  video.play().catch(() => {});
}

function closePlayer() {
  const video = $("videoPlayer");

  video.pause();
  video.removeAttribute("src");
  video.load();

  $("playerModal").classList.add("hidden");
}
