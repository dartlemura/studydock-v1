import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const config = window.STUDYDOCK_CONFIG || {};
const SUPABASE_URL = config.SUPABASE_URL;
const SUPABASE_ANON_KEY = config.SUPABASE_ANON_KEY;
const BUCKET = "study-files";
const MAX_FILE_SIZE = 50 * 1024 * 1024;

const $ = (selector) => document.querySelector(selector);
const authScreen = $("#authScreen");
const appScreen = $("#appScreen");
const authForm = $("#authForm");
const authMessage = $("#authMessage");
const authSubmit = $("#authSubmit");
const signInTab = $("#signInTab");
const signUpTab = $("#signUpTab");
const fileInput = $("#fileInput");
const editorDialog = $("#editorDialog");
const folderDialog = $("#folderDialog");
const toast = $("#toast");

let supabase = null;
let authMode = "signin";
let currentUser = null;
let currentView = "all";
let currentFolderId = null;
let folders = [];
let items = [];
let editingItem = null;
let editingFolder = null;
let realtimeChannel = null;
let toastTimer = null;
let isBooting = false;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function setStatus(message = "") {
  $("#statusBar").textContent = message;
}

function setAuthMessage(message = "", isError = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("error", isError);
}

function friendlyError(error) {
  const message = error?.message || "Something went wrong. Please try again.";
  if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
  if (/user already registered/i.test(message)) return "This email already has an account. Sign in instead.";
  if (/password should be at least/i.test(message)) return "Choose a password with at least 6 characters.";
  if (/failed to fetch|networkerror|load failed|err_name_not_resolved/i.test(message)) return "Could not reach Supabase. Check the project URL and your internet connection.";
  return message;
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignUp = mode === "signup";
  signInTab.classList.toggle("active", !isSignUp);
  signUpTab.classList.toggle("active", isSignUp);
  authSubmit.innerHTML = isSignUp ? 'Create account <span>↗</span>' : 'Sign in <span>↗</span>';
  $("#authPassword").setAttribute("autocomplete", isSignUp ? "new-password" : "current-password");
  setAuthMessage("");
}

signInTab.addEventListener("click", () => setAuthMode("signin"));
signUpTab.addEventListener("click", () => setAuthMode("signup"));

function showAuth() {
  currentUser = null;
  isBooting = false;
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  appScreen.classList.add("hidden");
  authScreen.classList.remove("hidden");
  setAuthMessage("");
}

function showApp() {
  authScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");
  const email = currentUser?.email || "Your account";
  $("#accountEmail").textContent = email;
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!supabase) return;
  const email = $("#authEmail").value.trim();
  const password = $("#authPassword").value;
  authSubmit.disabled = true;
  authSubmit.textContent = authMode === "signup" ? "Creating account…" : "Signing in…";
  setAuthMessage("");
  try {
    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) {
        setAuthMessage("Account created. Opening your library…");
        await startApp(data.user);
      } else {
        setAuthMode("signin");
        setAuthMessage("Account created. Check your email for the confirmation link, then sign in.");
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await startApp(data.user);
    }
  } catch (error) {
    setAuthMessage(friendlyError(error), true);
  } finally {
    authSubmit.disabled = false;
    authSubmit.innerHTML = authMode === "signup" ? 'Create account <span>↗</span>' : 'Sign in <span>↗</span>';
  }
}
authForm.addEventListener("submit", handleAuthSubmit);

async function startApp(user) {
  if (!user || (currentUser?.id === user.id && !isBooting)) return;
  if (isBooting) return;
  isBooting = true;
  currentUser = user;
  showApp();
  setStatus("Syncing your library…");
  await loadData();
  subscribeToChanges();
  isBooting = false;
}

async function loadData() {
  if (!currentUser) return;
  const [folderResult, itemResult] = await Promise.all([
    supabase.from("folders").select("id, name, is_pinned, created_at").order("created_at", { ascending: true }),
    supabase.from("items").select("id, folder_id, type, title, content, storage_path, original_name, mime_type, file_size, is_pinned, created_at, updated_at").order("created_at", { ascending: false })
  ]);
  if (folderResult.error) {
    setStatus(`Could not load folders: ${friendlyError(folderResult.error)}`);
    return;
  }
  if (itemResult.error) {
    setStatus(`Could not load items: ${friendlyError(itemResult.error)}`);
    return;
  }
  folders = folderResult.data || [];
  items = itemResult.data || [];
  renderApp();
  setStatus("");
  $("#syncStatus").textContent = "Synced";
}

function subscribeToChanges() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase
    .channel(`studydock-${currentUser.id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "folders" }, () => loadData())
    .on("postgres_changes", { event: "*", schema: "public", table: "items" }, () => loadData())
    .subscribe((status) => {
      $("#syncStatus").textContent = status === "SUBSCRIBED" ? "Live sync on" : "Connecting…";
    });
}

function folderName(folderId) {
  return folders.find((folder) => folder.id === folderId)?.name || "No folder";
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Just now";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(date);
}

function formatSize(bytes) {
  if (!Number.isFinite(Number(bytes))) return "File";
  const size = Number(bytes);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getVisibleItems() {
  const query = $("#searchInput").value.trim().toLowerCase();
  let visible = [...items];
  if (currentView === "pinned") visible = visible.filter((item) => item.is_pinned);
  if (currentView === "folder" && currentFolderId) visible = visible.filter((item) => item.folder_id === currentFolderId);
  if (query) {
    visible = visible.filter((item) => `${item.title} ${item.content || ""} ${item.original_name || ""} ${folderName(item.folder_id)}`.toLowerCase().includes(query));
  }
  return visible.sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || new Date(b.created_at) - new Date(a.created_at));
}

function renderApp() {
  renderFolderNavigation();
  renderFolderOptions();
  renderMainContent();
}

function renderFolderNavigation() {
  const root = $("#folderNav");
  root.replaceChildren();
  folders.forEach((folder) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `folder-link ${currentView === "folder" && currentFolderId === folder.id ? "active" : ""}`;
    button.addEventListener("click", () => openFolder(folder.id));
    const emoji = document.createElement("span");
    emoji.className = "folder-emoji";
    emoji.textContent = "▰";
    const name = document.createElement("span");
    name.className = "folder-name";
    name.textContent = folder.name;
    button.append(emoji, name);
    if (folder.is_pinned) {
      const pin = document.createElement("span");
      pin.className = "folder-pin";
      pin.textContent = "◆";
      button.append(pin);
    }
    root.append(button);
  });
  document.querySelectorAll(".nav-link").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === currentView && currentView !== "folder");
  });
}

function renderFolderOptions(selectedId = null) {
  const select = $("#itemFolder");
  const currentValue = selectedId ?? select.value;
  select.replaceChildren();
  const noFolder = document.createElement("option");
  noFolder.value = "";
  noFolder.textContent = "No folder";
  select.append(noFolder);
  folders.forEach((folder) => {
    const option = document.createElement("option");
    option.value = folder.id;
    option.textContent = folder.name;
    select.append(option);
  });
  if (currentValue && folders.some((folder) => folder.id === currentValue)) select.value = currentValue;
}

function createIconButton(label, title, handler, extraClass = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `icon-button ${extraClass}`;
  button.title = title;
  button.setAttribute("aria-label", title);
  button.textContent = label;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    handler();
  });
  return button;
}

function renderMainContent() {
  const query = $("#searchInput").value.trim();
  const isFolder = currentView === "folder" && currentFolderId;
  const currentFolder = folders.find((folder) => folder.id === currentFolderId);
  const isPinned = currentView === "pinned";
  $("#pageTitle").textContent = isFolder ? currentFolder?.name || "Folder" : isPinned ? "Pinned" : "All resources";
  $("#pageEyebrow").textContent = isFolder ? "YOUR FOLDER" : isPinned ? "QUICK ACCESS" : "YOUR SPACE";
  $("#pageSubtitle").textContent = isFolder ? "Everything saved in this folder." : isPinned ? "The things you marked to find quickly." : "Your study material, all in one place.";
  $("#folderSection").classList.toggle("hidden", isFolder || isPinned || Boolean(query));
  $("#itemsHeading").textContent = query ? "Search results" : isPinned ? "Pinned resources" : isFolder ? "Folder contents" : "Recently added";

  const folderRoot = $("#folderGrid");
  folderRoot.replaceChildren();
  let visibleFolders = folders;
  if (isPinned) visibleFolders = folders.filter((folder) => folder.is_pinned);
  if (query) visibleFolders = folders.filter((folder) => folder.name.toLowerCase().includes(query));
  visibleFolders.forEach((folder) => folderRoot.append(createFolderCard(folder)));
  $("#folderCount").textContent = `${visibleFolders.length} ${visibleFolders.length === 1 ? "folder" : "folders"}`;

  const visibleItems = getVisibleItems();
  const itemRoot = $("#itemGrid");
  itemRoot.replaceChildren();
  visibleItems.forEach((item) => itemRoot.append(createItemCard(item)));
  $("#itemCount").textContent = `${visibleItems.length} ${visibleItems.length === 1 ? "item" : "items"}`;

  const noFolders = visibleFolders.length === 0;
  const noItems = visibleItems.length === 0;
  const showEmpty = noItems && (isFolder || (isPinned && noFolders) || (query && noFolders) || (!isFolder && !isPinned && !query && items.length === 0));
  $("#emptyState").classList.toggle("hidden", !showEmpty);
  if (showEmpty) {
    $("#emptyTitle").textContent = query ? "No matches found." : isFolder ? "This folder is empty." : isPinned ? "Nothing pinned yet." : "Your library starts here.";
    $("#emptyText").textContent = query ? "Try another search term." : "Add a note or upload your first study file.";
  }
  if (!isFolder && !isPinned && !query) {
    $("#folderSection").classList.toggle("hidden", folders.length === 0);
  }
}

function createFolderCard(folder) {
  const card = document.createElement("div");
  card.className = "folder-card";
  const main = document.createElement("button");
  main.type = "button";
  main.className = "folder-card-open";
  main.style.cssText = "display:flex;align-items:center;gap:11px;min-width:0;flex:1;border:0;background:transparent;padding:0;text-align:left;";
  main.addEventListener("click", () => openFolder(folder.id));
  const icon = document.createElement("span");
  icon.className = "folder-card-icon";
  icon.textContent = "▰";
  const copy = document.createElement("span");
  copy.className = "folder-card-copy";
  const name = document.createElement("span");
  name.className = "folder-card-name";
  name.textContent = folder.name;
  const count = document.createElement("span");
  count.className = "folder-card-count";
  const itemCount = items.filter((item) => item.folder_id === folder.id).length;
  count.textContent = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
  copy.append(name, count);
  main.append(icon, copy);
  const actions = document.createElement("div");
  actions.className = "folder-card-actions";
  actions.append(createIconButton(folder.is_pinned ? "◆" : "◇", folder.is_pinned ? "Unpin folder" : "Pin folder", () => toggleFolderPin(folder)));
  actions.append(createIconButton("···", "Folder options", () => openFolderOptions(folder)));
  card.append(main, actions);
  return card;
}

function createItemCard(item) {
  const card = document.createElement("article");
  card.className = "item-card";
  const top = document.createElement("div");
  top.className = "item-card-top";
  const type = document.createElement("div");
  type.className = "file-type";
  const typeIcon = document.createElement("span");
  typeIcon.className = "file-type-icon";
  typeIcon.textContent = item.type === "note" ? "✎" : getFileIcon(item.mime_type, item.original_name);
  const typeLabel = document.createElement("span");
  typeLabel.textContent = item.type === "note" ? "NOTE" : getFileLabel(item.mime_type, item.original_name);
  type.append(typeIcon, typeLabel);
  const actions = document.createElement("div");
  actions.className = "item-card-actions";
  actions.append(createIconButton(item.is_pinned ? "◆" : "◇", item.is_pinned ? "Unpin item" : "Pin item", () => toggleItemPin(item)));
  actions.append(createIconButton("···", "Item options", () => openItemOptions(item)));
  top.append(type, actions);
  const title = document.createElement("button");
  title.type = "button";
  title.className = "item-card-title";
  title.textContent = item.title || item.original_name || "Untitled";
  title.addEventListener("click", () => openItem(item));
  const preview = document.createElement("p");
  preview.className = "item-card-preview";
  preview.textContent = item.type === "note" ? (item.content || "No text yet") : `${item.original_name || "File"} · ${formatSize(item.file_size)}`;
  const footer = document.createElement("div");
  footer.className = "item-card-footer";
  const folder = document.createElement("span");
  folder.className = "item-folder-label";
  folder.textContent = item.folder_id ? `▰ ${folderName(item.folder_id)}` : "Unsorted";
  const date = document.createElement("span");
  date.textContent = formatDate(item.created_at);
  footer.append(folder, date);
  card.append(top, title, preview, footer);
  return card;
}

function getFileIcon(mime, name = "") {
  if (mime?.startsWith("image/")) return "▧";
  if (mime === "application/pdf" || name.toLowerCase().endsWith(".pdf")) return "▤";
  if (mime?.includes("word") || /\.(doc|docx)$/i.test(name)) return "W";
  if (mime?.includes("sheet") || /\.(xls|xlsx|csv)$/i.test(name)) return "▦";
  if (mime?.startsWith("video/")) return "▶";
  if (mime?.startsWith("audio/")) return "♫";
  return "↗";
}
function getFileLabel(mime, name = "") {
  if (mime?.startsWith("image/")) return "IMAGE";
  if (mime === "application/pdf" || name.toLowerCase().endsWith(".pdf")) return "PDF";
  if (mime?.includes("word") || /\.(doc|docx)$/i.test(name)) return "DOCUMENT";
  if (mime?.includes("sheet") || /\.(xls|xlsx|csv)$/i.test(name)) return "SPREADSHEET";
  if (mime?.startsWith("video/")) return "VIDEO";
  if (mime?.startsWith("audio/")) return "AUDIO";
  return "FILE";
}

function setView(view) {
  currentView = view;
  currentFolderId = null;
  renderApp();
}
function openFolder(folderId) {
  currentView = "folder";
  currentFolderId = folderId;
  $("#searchInput").value = "";
  renderApp();
  if (window.innerWidth <= 720) window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));

function openEditor(item = null) {
  editingItem = item;
  const isNote = !item || item.type === "note";
  $("#dialogEyebrow").textContent = item ? (isNote ? "EDIT NOTE" : "EDIT FILE DETAILS") : "QUICK NOTE";
  $("#dialogTitle").textContent = item ? (isNote ? "Edit note" : "Organise file") : "New note";
  $("#itemTitle").value = item?.title || "";
  $("#itemContent").value = item?.content || "";
  $("#noteContentWrap").classList.toggle("hidden", !isNote);
  $("#saveItemButton").textContent = item ? "Save changes" : "Save note";
  renderFolderOptions(item?.folder_id || (currentView === "folder" ? currentFolderId : null));
  editorDialog.showModal();
  setTimeout(() => $("#itemTitle").focus(), 50);
}

$("#newNoteButton").addEventListener("click", () => openEditor());
$("#sidebarNewNote").addEventListener("click", () => openEditor());
$("#emptyNewNote").addEventListener("click", () => openEditor());

async function saveItem(event) {
  event.preventDefault();
  const title = $("#itemTitle").value.trim();
  const content = $("#itemContent").value.trim();
  const folderId = $("#itemFolder").value || null;
  if (!title) return;
  $("#saveItemButton").disabled = true;
  try {
    if (editingItem) {
      const update = { title, folder_id: folderId, updated_at: new Date().toISOString() };
      if (editingItem.type === "note") update.content = content;
      const { error } = await supabase.from("items").update(update).eq("id", editingItem.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("items").insert({
        user_id: currentUser.id,
        folder_id: folderId,
        type: "note",
        title,
        content,
        is_pinned: false
      });
      if (error) throw error;
    }
    editorDialog.close();
    await loadData();
    showToast(editingItem ? "Changes saved" : "Note saved");
    editingItem = null;
  } catch (error) {
    showToast(friendlyError(error));
  } finally {
    $("#saveItemButton").disabled = false;
  }
}
$("#editorForm").addEventListener("submit", saveItem);

function openFolderDialog(folder = null) {
  editingFolder = folder;
  $("#folderDialogTitle").textContent = folder ? "Rename folder" : "New folder";
  $("#folderName").value = folder?.name || "";
  folderDialog.showModal();
  setTimeout(() => $("#folderName").focus(), 50);
}
$("#addFolderButton").addEventListener("click", () => openFolderDialog());
$("#mainAddFolderButton").addEventListener("click", () => openFolderDialog());
async function saveFolder(event) {
  event.preventDefault();
  const name = $("#folderName").value.trim();
  if (!name) return;
  try {
    let result;
    if (editingFolder) {
      result = await supabase.from("folders").update({ name }).eq("id", editingFolder.id);
    } else {
      result = await supabase.from("folders").insert({ user_id: currentUser.id, name, is_pinned: false });
    }
    if (result.error) throw result.error;
    folderDialog.close();
    await loadData();
    showToast(editingFolder ? "Folder renamed" : "Folder created");
    editingFolder = null;
  } catch (error) {
    showToast(friendlyError(error));
  }
}
$("#folderForm").addEventListener("submit", saveFolder);

async function toggleItemPin(item) {
  const { error } = await supabase.from("items").update({ is_pinned: !item.is_pinned }).eq("id", item.id);
  if (error) return showToast(friendlyError(error));
  await loadData();
  showToast(item.is_pinned ? "Item unpinned" : "Item pinned");
}
async function toggleFolderPin(folder) {
  const { error } = await supabase.from("folders").update({ is_pinned: !folder.is_pinned }).eq("id", folder.id);
  if (error) return showToast(friendlyError(error));
  await loadData();
  showToast(folder.is_pinned ? "Folder unpinned" : "Folder pinned");
}

function openItemOptions(item) {
  const choice = window.prompt("Type an action: edit / pin / delete", item.type === "note" ? "edit" : "edit");
  if (!choice) return;
  const action = choice.trim().toLowerCase();
  if (action === "edit" || action === "move") openEditor(item);
  else if (action === "pin") toggleItemPin(item);
  else if (action === "delete") deleteItem(item);
  else showToast("Choose edit, pin or delete");
}
function openFolderOptions(folder) {
  const choice = window.prompt("Type an action: rename / pin / delete", "rename");
  if (!choice) return;
  const action = choice.trim().toLowerCase();
  if (action === "rename") openFolderDialog(folder);
  else if (action === "pin") toggleFolderPin(folder);
  else if (action === "delete") deleteFolder(folder);
  else showToast("Choose rename, pin or delete");
}

async function deleteItem(item) {
  if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return;
  try {
    if (item.storage_path) {
      const { error: storageError } = await supabase.storage.from(BUCKET).remove([item.storage_path]);
      if (storageError) throw storageError;
    }
    const { error } = await supabase.from("items").delete().eq("id", item.id);
    if (error) throw error;
    await loadData();
    showToast("Item deleted");
  } catch (error) { showToast(friendlyError(error)); }
}
async function deleteFolder(folder) {
  const count = items.filter((item) => item.folder_id === folder.id).length;
  if (!window.confirm(`Delete folder “${folder.name}”? ${count ? `${count} item(s) will move to Unsorted.` : ""}`)) return;
  const { error } = await supabase.from("folders").delete().eq("id", folder.id);
  if (error) return showToast(friendlyError(error));
  if (currentFolderId === folder.id) setView("all");
  await loadData();
  showToast("Folder deleted");
}

async function openItem(item) {
  if (item.type === "note") return openEditor(item);
  const newTab = window.open("about:blank", "_blank");
  try {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(item.storage_path, 60 * 30);
    if (error) throw error;
    if (newTab) newTab.location.href = data.signedUrl;
    else window.location.href = data.signedUrl;
  } catch (error) {
    if (newTab) newTab.close();
    showToast(friendlyError(error));
  }
}

$("#uploadButton").addEventListener("click", () => fileInput.click());
$("#emptyUpload").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const files = [...(fileInput.files || [])];
  fileInput.value = "";
  if (!files.length) return;
  const folderId = currentView === "folder" ? currentFolderId : null;
  let completed = 0;
  for (const file of files) {
    if (file.size > MAX_FILE_SIZE) {
      showToast(`${file.name} is over the 50 MB limit`);
      continue;
    }
    setStatus(`Uploading ${file.name}…`);
    try {
      const safeName = file.name.replace(/[^\w.() -]/g, "_").slice(0, 110) || "upload";
      const storagePath = `${currentUser.id}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, file, {
        cacheControl: "3600",
        contentType: file.type || "application/octet-stream",
        upsert: false
      });
      if (uploadError) throw uploadError;
      const { error: insertError } = await supabase.from("items").insert({
        user_id: currentUser.id,
        folder_id: folderId,
        type: "file",
        title: file.name,
        original_name: file.name,
        storage_path: storagePath,
        mime_type: file.type || "application/octet-stream",
        file_size: file.size,
        is_pinned: false
      });
      if (insertError) {
        await supabase.storage.from(BUCKET).remove([storagePath]);
        throw insertError;
      }
      completed += 1;
    } catch (error) {
      showToast(`${file.name}: ${friendlyError(error)}`);
    }
  }
  await loadData();
  setStatus("");
  if (completed) showToast(`${completed} file${completed === 1 ? "" : "s"} uploaded`);
});

$("#searchInput").addEventListener("input", renderMainContent);
$("#signOutButton").addEventListener("click", () => supabase.auth.signOut());
$("#mobileSignOut").addEventListener("click", () => supabase.auth.signOut());

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => document.getElementById(button.dataset.close).close());
});

function init() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || SUPABASE_URL.includes("YOUR-PROJECT-ID") || SUPABASE_ANON_KEY.includes("YOUR_SUPABASE")) {
    setAuthMessage("Setup needed: copy config.example.js to config.js and add your Supabase URL and publishable key.", true);
    $("#authEmail").disabled = true;
    $("#authPassword").disabled = true;
    authSubmit.disabled = true;
    return;
  }
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => {
      if (session?.user) startApp(session.user);
      else if (!session) showAuth();
    }, 0);
  });
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) setAuthMessage(friendlyError(error), true);
    if (data.session?.user) startApp(data.session.user);
  });
}

init();
