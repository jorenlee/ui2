<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';

useHead({
  title: 'RCA General Assembly 2026 · The Memory Wall | La Salle University',
  meta: [{ name: 'description', content: 'Share your photos and hashtags from the Risk, Compliance & Audit Commission General Assembly, December 2–5, 2026, at La Salle University, Ozamiz.' }],
});

const config = useRuntimeConfig();
const auth = useAuth();
const sessionReady = ref(false);
const signedIn = computed(() => sessionReady.value && !!auth.token.value);
const sessionUser = computed(() => auth.user?.value || {});
const apiUrl = `${String(config.public.apiUrl).replace(/\/$/, '')}/api/rca/posts/`;
const posts = ref([]), hashtags = ref([]), totalPosts = ref(0), matchCount = ref(0);
const activeTag = ref(''), search = ref(''), layout = ref('grid');
const page = ref(0), hasMore = ref(false), loading = ref(true), galleryError = ref('');
const displayName = ref(''), caption = ref(''), hashtagInput = ref('#RCA2026');
const privacyConsent = ref(true);
const photos = ref([]), photoInput = ref(null), nameInput = ref(null);
const draggedPhotoUrl = ref(''), dropTargetUrl = ref('');
const maxPhotos = 30;
const maxPhotoSizeMB = 50;
const uploading = ref(false), entryError = ref(''), entrySuccess = ref('');
const photoDialog = ref(null), selectedPost = ref(null);
const deleteModal = ref(null), deleteCancelButton = ref(null);
let deleteReturnFocus = null;
const activePhotos = ref({}), selectedPhotoIndex = ref(0);
const selectedPhotoUrls = computed(() => postPhotos(selectedPost.value));
const suggestedTags = ['RCA2026', 'RCAGeneralAssembly', 'LaSalleOzamiz', 'OneLaSalle'];
const parsedTags = computed(() => [...new Set(hashtagInput.value.trim().split(/[\s,]+/).filter(Boolean).map(tag => tag.replace(/^#+/, '').toLowerCase()))]);
const validTags = computed(() => parsedTags.value.length > 0 && parsedTags.value.length <= 8 && hashtagInput.value.length <= 512 && parsedTags.value.every(tag => /^[\p{L}\p{N}_]{1,40}$/u.test(tag)));
const canSubmit = computed(() => photos.value.length > 0 && !!displayName.value.trim() && validTags.value && privacyConsent.value && !uploading.value);
let generation = 0, searchTimer, disposed = false, pendingRequestId = '';
const controllers = new Set();

async function request(url, options = {}) {
  const controller = new AbortController();
  controllers.add(controller);
  const timeout = setTimeout(() => controller.abort(), options.method === 'POST' ? 120000 : 20000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data.error || data.detail || (response.status === 413 ? 'These photos are too large for the server. Try fewer or smaller photos.' : 'We could not reach the gallery. Please try again.');
      throw new Error(msg);
    }
    return data;
  } finally { clearTimeout(timeout); controllers.delete(controller); }
}

async function loadGallery(reset = true) {
  const current = ++generation;
  const requestedPage = reset ? 1 : page.value + 1;
  const params = new URLSearchParams({ page: String(requestedPage) });
  if (activeTag.value) params.set('hashtag', activeTag.value);
  if (search.value.trim()) params.set('q', search.value.trim());
  loading.value = true;
  galleryError.value = '';
  try {
    const data = await request(`${apiUrl}?${params}`);
    if (disposed || current !== generation) return;
    if (!Array.isArray(data.posts) || !Array.isArray(data.hashtags)) throw new Error('The RCA gallery is unavailable. Please try again shortly.');
    const known = new Set(posts.value.map(post => post.id));
    posts.value = reset ? data.posts : [...posts.value, ...data.posts.filter(post => !known.has(post.id))];
    hashtags.value = data.hashtags; totalPosts.value = data.total_posts; matchCount.value = data.count;
    page.value = requestedPage; hasMore.value = data.has_more;
  } catch (error) {
    if (!disposed && current === generation) galleryError.value = error.name === 'AbortError' ? 'The gallery took too long to respond. Please try again.' : error.message;
  } finally { if (!disposed && current === generation) loading.value = false; }
}

function filterByTag(tag) { activeTag.value = activeTag.value === tag ? '' : tag; }
function clearFilters() { search.value = ''; activeTag.value = ''; }
function discardDeletedPosts(ids) {
  const removed = new Set(ids);
  posts.value = posts.value.filter(post => !removed.has(post.id));
  ids.forEach(id => { delete activePhotos.value[id]; });
}
function changedDraft() { pendingRequestId = ''; entrySuccess.value = ''; entryError.value = ''; }
function addHashtag(tag) {
  if (uploading.value || parsedTags.value.includes(tag.toLowerCase())) return;
  hashtagInput.value = `${hashtagInput.value.trim()} #${tag}`.trim();
  changedDraft();
}
function clearPhoto() {
  endPhotoDrag();
  photos.value.forEach(photo => URL.revokeObjectURL(photo.previewUrl));
  photos.value = [];
  if (photoInput.value) photoInput.value.value = '';
}
function removePhoto(index) {
  if (uploading.value) return;
  endPhotoDrag();
  const [photo] = photos.value.splice(index, 1);
  if (photo) URL.revokeObjectURL(photo.previewUrl);
  changedDraft();
}
function moveDraftPhoto(from, to) {
  if (uploading.value || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= photos.value.length || to >= photos.value.length || from === to) return;
  const [photo] = photos.value.splice(from, 1);
  photos.value.splice(to, 0, photo);
  changedDraft();
}
function startPhotoDrag(event, photo) {
  if (uploading.value) { event.preventDefault(); return; }
  draggedPhotoUrl.value = photo.previewUrl;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', photo.previewUrl);
  }
}
function dragOverPhoto(event, photo) {
  if (uploading.value || !draggedPhotoUrl.value) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  dropTargetUrl.value = photo.previewUrl;
}
function dropPhoto(index) {
  const from = photos.value.findIndex(photo => photo.previewUrl === draggedPhotoUrl.value);
  endPhotoDrag();
  moveDraftPhoto(from, index);
}
function endPhotoDrag() { draggedPhotoUrl.value = ''; dropTargetUrl.value = ''; }
function choosePhoto(event) {
  if (uploading.value) return;
  const files = Array.from(event.target.files || []);
  event.target.value = '';
  if (!files.length) return;
  entryError.value = ''; entrySuccess.value = '';
  if (photos.value.length + files.length > maxPhotos) {
    entryError.value = `Choose up to ${maxPhotos} photos per moment.`;
    return;
  }
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp'];
  for (const file of files) {
    const validExt = /\.(?:jpe?g|png|webp)$/i.test(file.name || '');
    if (!(allowedTypes.includes(file.type) || validExt)) {
      entryError.value = 'Choose JPG, PNG or WebP photos.';
      return;
    }
    if (!file.size || file.size > maxPhotoSizeMB * 1024 * 1024) { entryError.value = `Choose photos up to ${maxPhotoSizeMB} MB each.`; return; }
  }
  changedDraft();
  photos.value.push(...files.map(file => ({ file, previewUrl: URL.createObjectURL(file) })));
}
async function optimizePhotoForUpload(file) {
  if (!file || typeof document === 'undefined') return file;
  const maxDimension = 2400;
  const shouldResize = file.size > 3 * 1024 * 1024;
  if (!shouldResize) return file;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objectUrl;
    });
    const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob || blob.size >= file.size) return file;
    const baseName = (file.name || 'photo.jpg').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
async function focusComposer() {
  document.getElementById('share-moment')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  await nextTick(); nameInput.value?.focus({ preventScroll: true });
}
async function submitPost() {
  if (!canSubmit.value) return;
  uploading.value = true; entryError.value = ''; entrySuccess.value = '';
  pendingRequestId ||= crypto.randomUUID();
  try {
    const body = new FormData();
    body.append('request_id', pendingRequestId); body.append('display_name', displayName.value.trim());
    body.append('caption', caption.value.trim()); body.append('hashtags', parsedTags.value.map(tag => `#${tag}`).join(' '));
    for (const photo of photos.value) {
      const preparedPhoto = await optimizePhotoForUpload(photo.file);
      if (disposed) return;
      body.append('photos', preparedPhoto);
    }
    const data = await request(apiUrl, { method: 'POST', body });
    if (!data.post?.id || !data.post?.moderation_status) throw new Error('The server did not confirm your submission. Please try again.');
    if (disposed) return;
    clearPhoto(); caption.value = ''; hashtagInput.value = '#RCA2026'; pendingRequestId = '';
    entrySuccess.value = 'Thank you for sharing!';
    clearTimeout(searchTimer); search.value = ''; activeTag.value = '';
    await loadGallery(true);
    if (photoSettings.authorized) await photoSettings.loadReview();
  } catch (error) {
    console.error('RCA upload error:', error);
    if (!disposed) entryError.value = error.name === 'AbortError' ? 'Your upload timed out. Retry to check and recover the same post.' : error.message;
  } finally { if (!disposed) uploading.value = false; }
}
function initials(name) { return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase(); }
function postDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }).format(date);
}
function postPhotos(post) {
  return post?.photo_urls?.length ? post.photo_urls : post?.photo_url ? [post.photo_url] : [];
}
function cardPhotoIndex(post) { return Math.min(activePhotos.value[post.id] || 0, Math.max(0, postPhotos(post).length - 1)); }
function cardPhoto(post) { return postPhotos(post)[cardPhotoIndex(post)]; }
function movePhoto(direction) {
  const count = selectedPhotoUrls.value.length;
  if (count) selectedPhotoIndex.value = (selectedPhotoIndex.value + direction + count) % count;
}
async function openPhoto(post, index = cardPhotoIndex(post)) {
  selectedPost.value = post; selectedPhotoIndex.value = index;
  await nextTick(); photoDialog.value?.showModal();
}
function closePhoto() { photoDialog.value?.close(); }
function trapDeleteFocus(event) {
  if (event.key !== 'Tab') return;
  const buttons = [...(deleteModal.value?.querySelectorAll('button:not(:disabled)') || [])];
  if (!buttons.length) { event.preventDefault(); return; }
  const first = buttons[0], last = buttons[buttons.length - 1];
  if (!buttons.includes(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}
watch([activeTag, search], () => {
  ++generation; clearTimeout(searchTimer);
  posts.value = []; page.value = 0; hasMore.value = false; loading.value = true; galleryError.value = '';
  if (photoSettings.authorized) photoSettings.invalidate();
  searchTimer = setTimeout(() => refreshGallery(), 300);
});
onMounted(() => {
  auth.init(); sessionReady.value = true;
  if (typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    if (url.searchParams.has('token')) {
      url.searchParams.delete('token');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }
  return loadGallery();
});

function createPhotoSettings() {
  const config = useRuntimeConfig();
  const { token } = auth;
  const endpoint = `${String(config.public.apiUrl).replace(/\/$/, '')}/api/rca/moderation/`;
  const authorized = ref(false), posts = ref([]), selected = ref([]);
  const expanded = ref(false);
  const status = ref('all'), page = ref(1), count = ref(0), hasMore = ref(false);
  const loading = ref(false), saving = ref(false), error = ref(''), success = ref('');
  const deleteIds = ref([]), deleteError = ref('');
  const allSelected = computed(() => posts.value.length > 0 && posts.value.every(post => selected.value.includes(post.id)));
  let generation = 0, disposed = false;
  const controllers = new Set();

  async function api(options = {}, query = '') {
    const controller = new AbortController();
    controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`${endpoint}${query}`, { ...options, cache: 'no-store', signal: controller.signal });
      const data = await response.json();
      if (!response.ok) {
        const failure = new Error(data.error || data.detail || 'Unable to update gallery approval.');
        failure.status = response.status;
        throw failure;
      }
      return data;
    } finally { clearTimeout(timeout); controllers.delete(controller); }
  }

  async function loadReview(targetPage = 1) {
    const current = ++generation;
    loading.value = true; error.value = ''; selected.value = [];
    try {
      const params = new URLSearchParams({ status: status.value, page: String(targetPage) });
      if (activeTag.value) params.set('hashtag', activeTag.value);
      if (search.value.trim()) params.set('q', search.value.trim());
      const data = await api({}, `?${params}`);
      if (disposed || current !== generation) return;
      if (!Array.isArray(data.posts)) throw new Error('The review queue is unavailable. Try again.');
      authorized.value = true; posts.value = data.posts; count.value = data.count;
      page.value = targetPage; hasMore.value = data.has_more;
    } catch (err) {
      if (!disposed && current === generation) {
        if (err.status === 401 || err.status === 403) clearAccess();
        error.value = err.name === 'AbortError' ? 'The review queue took too long to respond. Try again.' : err.message;
      }
    } finally { if (!disposed && current === generation) loading.value = false; }
  }

  function toggleAll() { selected.value = allSelected.value ? [] : posts.value.map(post => post.id); }
  function toggleControls() {
    if (!authorized.value || saving.value || loading.value) return;
    expanded.value = !expanded.value;
  }
  function changeStatus(value) {
    if (saving.value || loading.value) return;
    status.value = value; success.value = ''; posts.value = []; loadReview();
  }
  function requestDelete(ids = selected.value) {
    if (!authorized.value || saving.value || loading.value || !ids.length || !ids.every(id => posts.value.some(post => post.id === id))) return;
    deleteReturnFocus = typeof document !== 'undefined' ? document.activeElement : null;
    deleteIds.value = [...new Set(ids)]; deleteError.value = '';
    closePhoto(); selectedPost.value = null;
    nextTick(() => deleteCancelButton.value?.focus());
  }
  function cancelDelete() {
    if (saving.value) return;
    deleteIds.value = []; deleteError.value = '';
    const target = deleteReturnFocus; deleteReturnFocus = null;
    nextTick(() => { if (target?.isConnected) target.focus(); });
  }
  async function confirmDelete() {
    if (!deleteIds.value.length) return;
    const operation = review('delete', [...deleteIds.value]);
    nextTick(() => deleteModal.value?.focus());
    const deleted = await operation;
    if (deleted) cancelDelete();
  }
  async function review(action, ids = selected.value) {
    if (!authorized.value || saving.value || loading.value || !ids.length) return false;
    if (action === 'delete' && (!deleteIds.value.length || ids.length !== deleteIds.value.length || !ids.every(id => deleteIds.value.includes(id)))) return false;
    saving.value = true; error.value = ''; success.value = ''; deleteError.value = '';
    const reviewingToken = token.value;
    try {
      const data = await api({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids }) });
      if (disposed || reviewingToken !== token.value || !authorized.value) return false;
      success.value = action === 'delete'
        ? `${data.updated} ${data.updated === 1 ? 'moment' : 'moments'} deleted.`
        : `${data.updated} ${data.updated === 1 ? 'photo' : 'photos'} ${action === 'approve' ? 'approved for public view' : 'rejected and hidden from public view'}.`;
      closePhoto(); selectedPost.value = null;
      if (action === 'delete') {
        const removed = new Set(ids);
        posts.value = posts.value.filter(post => !removed.has(post.id)); selected.value = [];
        discardDeletedPosts(ids);
      }
      const targetPage = action === 'delete' ? Math.max(1, page.value - (posts.value.length ? 0 : 1)) : 1;
      await loadGallery(true);
      await loadReview(targetPage);
      return true;
    } catch (err) {
      if (!disposed && reviewingToken === token.value) {
        if (err.status === 401 || err.status === 403) clearAccess();
        error.value = err.name === 'AbortError' ? 'The update timed out. Refresh to check approval before retrying.' : err.message;
        if (action === 'delete' && authorized.value) deleteError.value = error.value;
      }
      return false;
    } finally { if (!disposed) saving.value = false; }
  }
  async function setPublicView(post, event) {
    const input = event.target;
    const wasPublic = post.is_public === true;
    const makePublic = input.checked;
    // The checkbox reflects the saved state until the server confirms the change.
    input.checked = wasPublic;
    if (!authorized.value || saving.value || loading.value || makePublic === wasPublic) return;
    await review(makePublic ? 'approve' : 'reject', [post.id]);
  }
  function invalidate() {
    ++generation; posts.value = []; selected.value = []; loading.value = true;
  }
  function clearAccess() {
    authorized.value = false; expanded.value = false; posts.value = []; selected.value = [];
    deleteIds.value = []; deleteError.value = ''; deleteReturnFocus = null;
    closePhoto(); selectedPost.value = null;
  }
  onMounted(() => {
    watch(token, value => {
      ++generation; controllers.forEach(controller => controller.abort());
      clearAccess(); success.value = ''; error.value = ''; loading.value = false;
      if (value) loadReview();
    }, { immediate: true });
  });
  onBeforeUnmount(() => { disposed = true; ++generation; controllers.forEach(controller => controller.abort()); });
  return { authorized, expanded, posts, selected, status, page, count, hasMore, loading, saving, error, success,
    deleteIds, deleteError, requestDelete, cancelDelete, confirmDelete,
    allSelected, loadReview, toggleAll, toggleControls, changeStatus, review, setPublicView, invalidate };
}
const photoSettings = reactive(createPhotoSettings());
const visiblePosts = computed(() => photoSettings.authorized ? photoSettings.posts : posts.value);
const visibleLoading = computed(() => photoSettings.authorized ? photoSettings.loading : loading.value);
const visibleError = computed(() => photoSettings.authorized ? photoSettings.error : galleryError.value);
const visibleCount = computed(() => photoSettings.authorized ? photoSettings.count : matchCount.value);
const visibleTotal = computed(() => photoSettings.authorized ? photoSettings.count : totalPosts.value);
function refreshGallery() {
  return Promise.all([loadGallery(true), ...(auth.token.value ? [photoSettings.loadReview()] : [])]);
}

onBeforeUnmount(() => {
  disposed = true; ++generation; clearTimeout(searchTimer);
  controllers.forEach(controller => controller.abort()); clearPhoto();
});
</script>

<template>
  <main class="min-h-screen bg-[#ffffff] font-sans text-base leading-relaxed text-[#153c2c] [&_svg]:stroke-current [&_svg]:[stroke-width:1.6] [&_:focus-visible]:outline [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-4 [&_:focus-visible]:outline-[#b28a3e] [&_button:disabled]:cursor-default [&_button:disabled]:opacity-50">


    <section aria-labelledby="event-title" class="px-5 relative overflow-hidden bg-[radial-gradient(ellipse_at_16%_8%,#4f834d70,transparent_40%),radial-gradient(ellipse_at_65%_120%,#59855390,transparent_55%),linear-gradient(125deg,#194329,#062418_65%,#163d25)] py-3 text-[#f5f4e7] sm:pb-6 sm:pt-8">
      <div class="lg:flex hidden lg:whitespace-nowrap items-start justify-between gap-3 text-xs font-semibold tracking-wide sm:gap-5 sm:tracking-widest">
        <p class="">AY 2026–2027<small class="block lg:max-w-[135px] text-xs leading-relaxed tracking-wide text-[#d2dec7] sm:max-w-none">QUALITY MANAGEMENT &amp; AUDIT SERVICES</small></p>
        <p class="lg:mt-0 mt-5">DECEMBER 2–5, 2026<small class="lg:ml-auto block text-xs leading-relaxed tracking-wide text-[#d2dec7] sm:max-w-none">LA SALLE UNIVERSITY, OZAMIZ</small></p>
      </div>
      <div class="py-2 text-center">

           <NuxtLink to="/" class="block mx-auto w-fit text-xs font-bold tracking-wide sm:text-sm" aria-label="La Salle University home">
       <img src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/20th%20Anniversary%20Emerald%20Logos-20260618T012425Z-3-001/20th%20Anniversary%20Emerald%20Logos/Emerald%20&%20Theme%20with%20Corp%20Logo.png" class="w-32 pb-3">
      </NuxtLink>
        <p class="text-xs tracking-[0.075em] sm:text-sm sm:tracking-[0.19em]">RISK, COMPLIANCE &amp; AUDIT COMMISSION</p>
        <h1 id="event-title" class="my-2 font-serif leading-[0.88] tracking-[-0.035em] lg:text-[40px] font-bold uppercase">General<span class="lg:pl-4 pl-2">Assembly</span></h1>
        <div aria-hidden="true" class="my-2 flex justify-center gap-8"><span class="h-px w-14 bg-[#c5d1af66]"></span><span class="h-px w-14 bg-[#c5d1af66]"></span></div>
        <p class="text-base leading-relaxed text-[#d9e3d2]">One Lasallian community.<br class="sm:hidden" /> A collection of shared moments.</p>
        <a href="#memory-wall" class="my-2 inline-block rounded-full border border-[#b4d19a60] bg-[#b7d5960d] px-4 py-1.5 text-sm tracking-wide hover:bg-[#b7d59625]">#RCA2026</a>


        
      </div>
      <div class="flex justify-center gap-4  pt-5 text-xs tracking-[0.1em] text-[#cfdbc5] sm:justify-between">
        <span>DE LA SALLE PHILIPPINES</span><span class="hidden sm:inline">THE PEOPLE. THE CONNECTIONS. THE MEMORIES.</span>
      </div>
    </section>

    <div class="lg:px-10 px-2 mx-auto grid items-start gap-9 pb-16 pt-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6 lg:pt-14 2xl:grid-cols-[minmax(0,1fr)_350px] 2xl:gap-9">
      <section id="memory-wall" aria-labelledby="wall-title" class="min-w-0 scroll-mt-7 lg:order-1 order-2">
        <div class="mb-6 flex items-center justify-between gap-3">
          <div>
            <p class="text-xs font-bold tracking-[0.12em] text-[#6a7a62]">THE RCA COMMUNITY GALLERY</p>
            <h2 id="wall-title" class="my-2 font-serif text-[1.8rem] font-normal leading-tight tracking-tight sm:text-[2.4rem]">Moments worth sharing<span class="text-[#9b9d65]">.</span></h2>
           
          </div>
          <span class="hidden whitespace-nowrap rounded-full border border-[#dce2d8] px-3 py-1.5 text-xs text-[#63765e] sm:block lg:hidden 2xl:block">{{ visibleTotal }} {{ visibleTotal === 1 ? 'moment' : 'moments' }}</span>
        </div>

        <div class="flex gap-2 sm:gap-2.5">
          <label class="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#dce2d8] bg-white px-3 focus-within:ring-2 focus-within:ring-[#51754d66]">
            <svg class="h-5 w-5 shrink-0 text-[#84917f]" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
            <span class="sr-only">Search names, captions or hashtags</span>
            <input v-model="search" class="min-w-0 w-full border-0 bg-transparent py-3 text-base outline-none focus-visible:!outline-none sm:text-sm" type="search" maxlength="150" placeholder="Find a moment or hashtag…" />
          </label>
          <div role="group" aria-label="Gallery view" class="flex gap-0.5 rounded-lg border border-[#dce2d8] bg-white p-1">
            <button type="button" :aria-pressed="layout === 'grid'" aria-label="Grid view" class="grid w-8 place-items-center rounded text-[#7d897b] aria-pressed:bg-[#e7eee2] aria-pressed:text-[#315d3b] sm:w-9" @click="layout = 'grid'"><svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg></button>
            <button type="button" :aria-pressed="layout === 'feed'" aria-label="Feed view" class="grid w-8 place-items-center rounded text-[#7d897b] aria-pressed:bg-[#e7eee2] aria-pressed:text-[#315d3b] sm:w-9" @click="layout = 'feed'"><svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="16" height="10" rx="1"/><path d="M4 18h16M4 21h10"/></svg></button>
          </div>
          <button v-if="photoSettings.authorized" type="button" aria-controls="rca-public-view-controls" :aria-expanded="photoSettings.expanded" :disabled="photoSettings.loading || photoSettings.saving" class="flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg border border-[#b7c9ac] bg-white px-3 text-sm font-semibold text-[#16563c] hover:bg-[#edf2e7]" @click="photoSettings.toggleControls">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m9 3-.6 2.2-2 .9-2-.6-2 3.5 1.5 1.7v2.6L2.4 15l2 3.5 2-.6 2 .9L9 21h4l.6-2.2 2-.9 2 .6 2-3.5-1.5-1.7v-2.6L19.6 9l-2-3.5-2 .6-2-.9L13 3z"/><circle cx="11" cy="12" r="3"/></svg>
            <span class="hidden sm:inline">Settings</span><span class="sr-only sm:hidden">Gallery settings</span>
          </button>
          <button type="button" class="grid w-10 shrink-0 place-items-center rounded-lg border border-[#dce2d8] bg-white text-[#7d897b] hover:bg-[#edf2e7] sm:w-11" :disabled="visibleLoading || photoSettings.saving" aria-label="Refresh gallery" @click="refreshGallery"><svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/></svg></button>
        </div>

        <div v-if="photoSettings.authorized" class="mt-4 space-y-3" aria-label="Photo public view controls">
          <div class="flex flex-wrap items-center gap-3 rounded-lg border border-[#b7c9ac] bg-[#f8faf3] p-3">
            <label class="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold">
              <input type="checkbox" class="h-5 w-5 accent-[#16563c]" :checked="photoSettings.allSelected" :indeterminate="photoSettings.selected.length > 0 && !photoSettings.allSelected" :disabled="photoSettings.loading || photoSettings.saving || !visiblePosts.length" @change="photoSettings.toggleAll" />
              Select all shown
            </label>
            <span class="text-sm text-[#63765e]" role="status">{{ photoSettings.selected.length }} selected</span>
            <div class="flex flex-wrap gap-2 sm:ml-auto">
              <button type="button" class="min-h-[44px] rounded-lg bg-[#16563c] px-4 py-2 text-sm font-semibold text-white" :disabled="photoSettings.loading || photoSettings.saving || !photoSettings.selected.length" @click="photoSettings.review('approve')">{{ photoSettings.saving ? 'Saving…' : 'Make selected public' }}</button>
              <button type="button" class="min-h-[44px] rounded-lg border border-[#cda896] bg-white px-4 py-2 text-sm font-semibold text-[#8c3f2e]" :disabled="photoSettings.loading || photoSettings.saving || !photoSettings.selected.length" @click="photoSettings.review('reject')">Hide selected</button>
              <button type="button" class="min-h-[44px] rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50" :disabled="photoSettings.loading || photoSettings.saving || !photoSettings.selected.length" @click="photoSettings.requestDelete()">Delete selected</button>
            </div>
          </div>
          <div v-if="photoSettings.expanded" id="rca-public-view-controls" class="rounded-lg border border-[#dce2d8] p-3">
            <h3 class="text-sm font-semibold">Gallery settings</h3>
            <p class="mt-1 text-sm text-[#63765e]">Review photos, then use the Public view checkbox or select several photos to change visibility together.</p>
            <div class="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter photos by visibility">
              <button v-for="item in [{ value: 'all', label: 'All photos' }, { value: 'approved', label: 'Public' }, { value: 'rejected', label: 'Hidden' }]" :key="item.value" type="button" :aria-pressed="photoSettings.status === item.value" :disabled="photoSettings.loading || photoSettings.saving" class="rounded-full border border-[#b7c9ac] bg-white px-4 py-2 text-sm aria-pressed:bg-[#16563c] aria-pressed:text-white" @click="photoSettings.changeStatus(item.value)">{{ item.label }}</button>
            </div>
          </div>
          <p v-if="photoSettings.success" role="status" class="rounded-lg bg-[#edf6e7] p-3 text-sm text-[#286041]">{{ photoSettings.success }}</p>
        </div>

        <div role="group" aria-label="Filter by hashtag" class="mb-6 mt-5 flex flex-wrap gap-2">
          <button type="button" :aria-pressed="!activeTag" class="max-w-full break-words rounded-full border border-[#dce2d8] px-3 py-1.5 text-sm text-[#53634e] aria-pressed:border-[#16563c] aria-pressed:bg-[#16563c] aria-pressed:text-white" @click="activeTag = ''">All</button>
          <button v-for="item in hashtags" :key="item.tag" type="button" :aria-pressed="activeTag === item.tag" class="max-w-full break-words rounded-full border border-[#dce2d8] px-3 py-1.5 text-sm text-[#53634e] aria-pressed:border-[#16563c] aria-pressed:bg-[#16563c] aria-pressed:text-white" @click="filterByTag(item.tag)">#{{ item.tag }} <span class="ml-1 opacity-70">{{ item.count }}</span></button>
          <button v-if="activeTag && !hashtags.some(item => item.tag === activeTag)" type="button" aria-pressed="true" class="max-w-full break-words rounded-full border border-[#16563c] bg-[#16563c] px-3 py-1.5 text-sm text-white" @click="activeTag = ''">#{{ activeTag }} ×</button>
        </div>
        <p class="sr-only" role="status">{{ visibleLoading ? 'Loading gallery' : `${visibleCount} matching moments` }}</p>
        <div v-if="visibleError" class="mb-5 rounded-lg border border-[#e1c7b8] bg-[#fff7ee] p-6 text-sm text-[#7b4c30]" role="alert">
          <strong>The wall is taking a moment.</strong><p class="my-2">{{ visibleError }}</p><button type="button" class="py-1 underline" :disabled="visibleLoading" @click="refreshGallery">Try again</button>
        </div>
        <div v-if="visibleLoading && !visiblePosts.length" class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3" aria-hidden="true">
          <div v-for="n in 6" :key="n" class="rounded-lg border border-[#dce2d8] bg-white p-3"><div class="aspect-square animate-pulse rounded bg-[#e9ede2] motion-reduce:animate-none"></div><span class="my-3.5 block h-2.5 w-[70%] rounded bg-[#edf0e8]"></span><span class="my-3.5 block h-2.5 w-2/5 rounded bg-[#edf0e8]"></span></div>
        </div>
        <div v-else-if="visiblePosts.length" data-gallery :data-view="layout" class="grid gap-3 sm:gap-4" :class="layout === 'feed' ? 'mx-auto max-w-[620px] grid-cols-1' : 'grid-cols-2 xl:grid-cols-5'" :aria-busy="visibleLoading">
          <article v-for="post in visiblePosts" :key="post.id" data-gallery-post class="min-w-0 overflow-hidden rounded-lg border border-[#dce2d8] bg-white">
            <div class="flex items-center gap-2 p-3" :class="layout === 'feed' ? 'sm:px-5 sm:py-4' : ''">
              <span aria-hidden="true" class="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e9eee0] text-xs font-bold text-[#516544]">{{ initials(post.display_name) }}</span>
              <div class="min-w-0"><h3 class="break-words text-sm font-semibold">{{ post.display_name }}</h3><time :datetime="post.created_at" class="mt-0.5 block text-xs text-[#6c7765]">{{ postDate(post.created_at) }} · PHT</time></div>
              <label v-if="photoSettings.authorized" class="ml-auto flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center px-1">
                <span class="sr-only">Select photo by {{ post.display_name }}</span>
                <input v-model="photoSettings.selected" type="checkbox" :value="post.id" :disabled="photoSettings.loading || photoSettings.saving" class="h-5 w-5 accent-[#16563c]" />
              </label>
            </div>
            <div class="relative">
            <button type="button" class="group relative block w-full overflow-hidden bg-[#e5eadf]" :class="layout === 'feed' ? 'aspect-[4/3]' : 'aspect-square'" :aria-label="`Open photo ${cardPhotoIndex(post) + 1} of ${postPhotos(post).length} shared by ${post.display_name}`" @click="openPhoto(post)">
              <img :src="cardPhoto(post)" :alt="post.caption || `RCA General Assembly moment shared by ${post.display_name}`" loading="lazy" width="600" height="600" class="h-full w-full transition-transform duration-300 group-hover:scale-[1.035] motion-reduce:transition-none" :class="layout === 'feed' ? 'object-contain' : 'object-cover'" />
              <span v-if="postPhotos(post).length > 1" class="absolute right-2.5 top-2.5 rounded-full bg-[#102a26cc] px-2 py-1 text-xs text-white">{{ cardPhotoIndex(post) + 1 }}/{{ postPhotos(post).length }}</span>
              <span aria-hidden="true" class="absolute bottom-2.5 right-2.5 grid h-8 w-8 place-items-center rounded-full border border-white/50 bg-[#102a2680] text-white"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none"><path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/></svg></span>
            </button>
            <div v-if="postPhotos(post).length > 1" class="absolute bottom-0 left-0 right-12 grid max-w-[208px] grid-cols-4 gap-1 overflow-hidden bg-[#102a2680] p-1" :aria-label="`Photos shared by ${post.display_name}`">
              <button v-for="(url, index) in postPhotos(post).slice(0, 3)" :key="index" type="button" class="h-11 min-w-0 overflow-hidden rounded border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" :class="cardPhotoIndex(post) === index ? 'border-white' : 'border-transparent opacity-70 hover:opacity-100'" :aria-label="`Show photo ${index + 1} of ${postPhotos(post).length} by ${post.display_name}`" :aria-pressed="cardPhotoIndex(post) === index" @click="activePhotos[post.id] = index">
                <img :src="url" alt="" loading="lazy" class="h-full w-full object-cover" />
              </button>
              <button v-if="postPhotos(post).length > 3" type="button" class="relative h-11 min-w-0 overflow-hidden rounded border-2 border-white/50 bg-[#102a26] text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" :aria-label="`View ${postPhotos(post).length - 3} more photos by ${post.display_name}`" @click="openPhoto(post, 3)">
                <img :src="postPhotos(post)[3]" alt="" loading="lazy" class="h-full w-full object-cover opacity-30" />
                <span class="absolute inset-0 grid place-items-center">+{{ postPhotos(post).length - 3 }}</span>
              </button>
            </div>
            </div>
            <div class="p-3 sm:p-4" :class="layout === 'feed' ? 'sm:!px-5' : ''">
              <div v-if="photoSettings.authorized" class="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span class="rounded-full bg-[#edf2e7] px-2 py-1 text-xs font-semibold text-[#53634e]">{{ post.is_public ? 'Public' : 'Hidden' }}</span>
                <label class="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold">
                  Public view
                  <input type="checkbox" role="switch" :checked="post.is_public" :disabled="photoSettings.loading || photoSettings.saving" :aria-label="`Public view for photo by ${post.display_name}`" class="h-5 w-5 accent-[#16563c]" @change="photoSettings.setPublicView(post, $event)" />
                </label>
              </div>
              <p v-if="post.caption" class="whitespace-pre-wrap break-words text-base leading-relaxed text-[#4d5e50]">{{ post.caption }}</p>
              <div class="mt-2 flex flex-wrap gap-x-2 gap-y-1"><button v-for="tag in post.hashtags" :key="tag" type="button" class="max-w-full break-words text-left text-xs font-medium text-[#50774a] hover:underline" @click="filterByTag(tag)">#{{ tag }}</button></div>
              <button v-if="photoSettings.authorized" type="button" class="mt-2 flex min-h-[44px] items-center gap-2 text-xs font-semibold text-red-700 hover:underline" :disabled="photoSettings.loading || photoSettings.saving" :aria-label="`Delete moment by ${post.display_name}`" @click="photoSettings.requestDelete([post.id])"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>Delete moment</button>
              <button type="button" class="mt-3.5 flex w-full items-center justify-between border-t border-[#edf0e9] pt-3 text-xs text-[#6b7a63]" @click="openPhoto(post)">View moment <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 19 6-5 4 3 3-6 4 5"/></svg></button>
            </div>
          </article>
        </div>
        <div v-else-if="!visibleError" class="rounded-xl border border-dashed border-[#cbd8c5] bg-[radial-gradient(ellipse_at_50%_0%,#e6eddf60,transparent_75%)] px-5 py-11 text-center sm:px-8 sm:py-[70px]">
          <span aria-hidden="true" class="mx-auto mb-6 grid h-[72px] w-[72px] -rotate-6 place-items-center rounded-3xl border border-[#d3ddc8] bg-[#eaf0e1] font-serif text-[43px] text-[#799366]">#</span>
          <p class="text-xs font-bold tracking-[0.12em] text-[#6a7a62]">{{ activeTag || search ? 'KEEP EXPLORING' : 'EVERY MEMORY STARTS SOMEWHERE' }}</p>
          <h3 class="my-3 font-serif text-3xl font-normal leading-tight sm:text-[34px]">{{ activeTag || search ? 'No moments found.' : 'Be the first on the wall.' }}</h3>
          <p class="mx-auto max-w-[350px] text-base leading-relaxed text-[#69766c]">{{ activeTag || search ? 'Try another name, caption or hashtag to find your people.' : 'A familiar face, a new connection, a moment from the assembly. Share yours with the community.' }}</p>
          <button type="button" class="mt-6 inline-flex min-h-[46px] items-center justify-center rounded-lg border border-[#16563c] bg-[#16563c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0b3d28]" @click="activeTag || search ? clearFilters() : focusComposer()">{{ activeTag || search ? 'Clear filters' : 'Share your first moment' }}</button>
          <span class="mt-8 block font-serif text-base italic text-[#78856c]">Together, we make the memories.</span>
        </div>
        <button v-if="hasMore && !photoSettings.authorized" type="button" class="mx-auto mt-8 block rounded-md border border-[#b7c7ae] bg-white px-8 py-3 text-sm text-[#16563c] hover:bg-[#edf2e7]" :disabled="visibleLoading" @click="loadGallery(false)">{{ visibleLoading ? 'Loading moments…' : 'More moments' }}</button>
        <div v-if="photoSettings.authorized" class="mt-6 flex items-center justify-center gap-4">
          <button type="button" class="min-h-[44px] rounded-lg border border-[#b7c9ac] px-4 text-sm" :disabled="photoSettings.loading || photoSettings.saving || photoSettings.page <= 1" @click="photoSettings.loadReview(photoSettings.page - 1)">Previous</button>
          <span class="text-sm">Page {{ photoSettings.page }}</span>
          <button type="button" class="min-h-[44px] rounded-lg border border-[#b7c9ac] px-4 text-sm" :disabled="photoSettings.loading || photoSettings.saving || !photoSettings.hasMore" @click="photoSettings.loadReview(photoSettings.page + 1)">Next</button>
        </div>
      </section>

      <aside class="lg:sticky lg:top-6 lg:order-2 order-1">
        <section id="share-moment" aria-labelledby="share-title" class="mx-auto w-full max-w-[580px] scroll-mt-6 rounded-xl border border-[#dce2d8] bg-white p-5">
          <div @click="focusComposer" class="flex items-center gap-3 bg-green-800 hover:bg-green-950 cursor-pointer rounded-2xl px-5 py-5 whitespace-nowrap shadow-2xl border-b-4 border-[#c9b878] via-[#f3e9ca] to-emerald-700">
            <span aria-hidden="true" class="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#dbe3d3] bg-[#f0f4e9] text-[#5e7c4d]"><svg class="h-6 w-6" viewBox="0 0 24 24" fill="none"><path d="m8 6 2-3h4l2 3h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/><circle cx="12" cy="13" r="4"/></svg></span>
            <div><p class="text-xs font-bold tracking-wide text-white">YOUR PERSPECTIVE BELONGS HERE</p>
              <h2 id="share-title" class="mt-1 font-serif text-[27px] font-normal leading-tight tracking-tight text-white">Share a moment.</h2></div>
          </div>
        
          <form @submit.prevent="submitPost">
            <fieldset :disabled="uploading" class="m-0 min-w-0 border-0 p-0 pt-3">
              <label for="rca-photo" class="relative mb-3 grid h-[166px] cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed border-[#b7c9ac] bg-[#f8faf3] focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[#b28a3e]">
                <span class="flex flex-col items-center gap-2 px-2 text-center"><svg class="mb-1 h-8 w-8 text-[#8ba178]" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 6"/></svg><strong class="text-sm font-medium">{{ photos.length ? 'Add more photos' : 'Choose photos' }}</strong><small id="rca-photo-help" class="text-xs text-[#6e7a64]">Up to {{ maxPhotos }} photos · JPG, PNG or WebP · {{ maxPhotoSizeMB }} MB each</small></span>
                <input id="rca-photo" ref="photoInput" type="file" multiple accept="image/jpeg,image/png,image/webp" :disabled="photos.length >= maxPhotos" class="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Choose your RCA event photos" aria-describedby="rca-photo-help" @change="choosePhoto" />
              </label>
              <div v-if="photos.length" class="mb-5">
                <div class="mb-2 flex items-center justify-between gap-2 text-xs"><span role="status">{{ photos.length }}/{{ maxPhotos }} photos selected</span><button type="button" class="min-h-[44px] text-[#7d5d49] hover:underline" @click="clearPhoto(); changedDraft()">Remove all</button></div>
                <p v-if="photos.length > 1" id="rca-photo-order-help" class="mb-3 text-xs leading-relaxed text-[#6c795f]">Drag photos to reorder, or tap Make cover. The first photo is the cover.</p>
                <div class="grid grid-cols-3 gap-2" role="group" aria-label="Selected photos in upload order" :aria-describedby="photos.length > 1 ? 'rca-photo-order-help' : undefined">
                  <div v-for="(photo, index) in photos" :key="photo.previewUrl" class="overflow-hidden rounded-lg border bg-[#e5eadf] transition-opacity motion-reduce:transition-none" :class="[!uploading && photos.length > 1 ? 'cursor-grab active:cursor-grabbing' : '', draggedPhotoUrl === photo.previewUrl ? 'opacity-50' : '', dropTargetUrl === photo.previewUrl && draggedPhotoUrl !== photo.previewUrl ? 'border-[#16563c] ring-2 ring-[#16563c] ring-offset-2' : index === 0 ? 'border-[#16563c]' : 'border-[#dbe2d5]']" :draggable="!uploading && photos.length > 1" :aria-label="`Photo ${index + 1}: ${photo.file.name}${index === 0 ? ', cover photo' : ''}`" @dragstart="startPhotoDrag($event, photo)" @dragover="dragOverPhoto($event, photo)" @dragleave.self="dropTargetUrl = ''" @drop.prevent.stop="dropPhoto(index)" @dragend="endPhotoDrag">
                    <div class="relative">
                      <img :src="photo.previewUrl" :alt="`Selected photo ${index + 1}: ${photo.file.name}`" draggable="false" class="aspect-square w-full select-none object-cover" />
                      <button type="button" draggable="false" class="absolute right-0 top-0 h-11 w-11 rounded-bl-lg bg-[#10251dcc] text-xl text-white" :aria-label="`Remove photo ${index + 1}: ${photo.file.name}`" @click.stop="removePhoto(index)">×</button>
                      <span class="absolute bottom-0 left-0 rounded-tr bg-[#10251dcc] px-2 py-1 text-xs text-white">{{ index + 1 }}</span>
                      <svg v-if="photos.length > 1" class="absolute left-1 top-1 h-5 w-5 rounded bg-[#10251dcc] p-0.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>
                    </div>
                    <button type="button" draggable="false" class="min-h-[44px] w-full px-1 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#16563c] focus-visible:outline-offset-[-3px]" :class="index === 0 ? 'bg-[#16563c] text-white' : 'bg-white text-[#16563c] hover:bg-[#edf6e7]'" :disabled="uploading || index === 0" :aria-label="index === 0 ? `Cover photo: ${photo.file.name}` : `Make ${photo.file.name} the cover photo`" @click.stop="endPhotoDrag(); moveDraftPhoto(index, 0)">{{ index === 0 ? 'Cover' : 'Make cover' }}</button>
                  </div>
                </div>
              </div>

              <label for="rca-name" class="mb-2 mt-4 flex items-center gap-1 text-sm font-semibold">Your name <span class="text-[#63874d]">*</span></label>
              <input id="rca-name" ref="nameInput" v-model="displayName" class="block w-full min-w-0 rounded-md border border-[#dbe2d5] bg-white px-3 py-2.5 text-base leading-relaxed placeholder:text-sm placeholder:text-[#7b8476]" type="text" autocomplete="name" maxlength="80" placeholder="How should we call you?" required @input="changedDraft" />

              <label for="rca-caption" class="mb-2 mt-4 flex items-center gap-1 text-sm font-semibold">A little about this moment <span class="ml-auto text-xs font-normal text-[#6b7662]">Optional</span></label>
              <textarea id="rca-caption" v-model="caption" class="block max-h-[350px] min-h-[72px] w-full min-w-0 resize-y rounded-md border border-[#dbe2d5] bg-white px-3 py-2.5 text-base leading-relaxed placeholder:text-sm placeholder:text-[#7b8476]" rows="3" maxlength="1500" placeholder="The people, the learnings, the little things…" @input="changedDraft"></textarea>
              <span class="mt-1 block text-right text-xs text-[#707b65]">{{ caption.length }}/1,500</span>

              <label for="rca-hashtags" class="mb-2 mt-4 flex items-center gap-1 text-sm font-semibold">Add your hashtags <span class="text-[#63874d]">*</span></label>
              <textarea id="rca-hashtags" v-model="hashtagInput" class="block max-h-[350px] min-h-[72px] w-full min-w-0 resize-y rounded-md border border-[#dbe2d5] bg-white px-3 py-2.5 text-base leading-relaxed text-[#4b7743] placeholder:text-sm placeholder:text-[#7b8476] aria-[invalid=true]:border-red-500" rows="2" maxlength="512" placeholder="#RCA2026 #OneLaSalle" required aria-describedby="rca-hashtag-help" :aria-invalid="hashtagInput.length > 0 && !validTags" @input="changedDraft"></textarea>
              <p id="rca-hashtag-help" class="mt-2 text-xs leading-relaxed text-[#6c795f]">Separate with spaces. Up to 8 tags; letters, numbers and underscores only.</p>
              <div aria-label="Suggested hashtags" class="mt-2.5 flex flex-wrap gap-1.5"><button v-for="tag in suggestedTags" :key="tag" type="button" class="rounded bg-[#f0f4e9] px-2 py-1 text-xs text-[#526a40] hover:bg-[#e0eacf]" :disabled="parsedTags.includes(tag.toLowerCase()) || parsedTags.length >= 8" @click="addHashtag(tag)">#{{ tag }}</button></div>
              <div class="mt-5 flex items-start gap-2.5">
                <input id="rca-privacy-consent" v-model="privacyConsent" type="checkbox" required class="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#16563c]" @change="changedDraft" />
                <div class="text-xs leading-relaxed text-[#68765e]">
                  <label for="rca-privacy-consent" class="cursor-pointer"><span class="font-semibold text-[#153c2c]">Data Privacy Consent</span> — I consent to La Salle University collecting data for the RCA Memory Wall.</label> 
                  <p><NuxtLink to="/data-privacy" target="_blank" rel="noopener noreferrer" class="font-medium text-[#16563c] underline hover:no-underline">Read the Data Privacy Notice<span class="sr-only"> (opens in a new tab)</span></NuxtLink></p>
                </div>
              </div>
            </fieldset>
            <p v-if="entryError" class="mt-4 rounded-md border border-[#eacabd] bg-[#fff2ed] p-3 text-sm leading-relaxed text-[#954433]" role="alert">{{ entryError }}</p>
            <p v-if="entrySuccess" class="mt-4 rounded-md border border-[#c4d9b7] bg-[#edf6e7] p-3 text-sm leading-relaxed text-[#286041]" role="status">{{ entrySuccess }}</p>
            <button type="submit" class="mt-6 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border border-[#16563c] bg-[#16563c] px-3 py-3 text-sm font-semibold text-white enabled:hover:bg-[#0b3d28]" :disabled="!canSubmit" :aria-busy="uploading"><span aria-hidden="true" class="text-xl font-normal leading-none">

<i class="fa fa-paper-plane"></i>

            </span>{{ uploading ? 'Submitting...' : 'Submit' }}</button>
          </form>
        </section>
        <div class="mx-auto my-6 w-full max-w-[580px] px-1.5"><strong class="text-sm font-medium text-[#63765a]">A shared space. A shared spirit.</strong><p class="lg:whitespace-nowrap tracking-tighter mt-1 text-xs leading-relaxed text-[#6e7a64]">Celebrate connections. Keep it kind. Make room for everyone's story.</p></div>
      </aside>
    </div>

    <footer class=" lg:px-10 px-1 justify-between gap-5 border-t border-[#dce2d8] pt-5  text-xs text-[#6e7a64]">
     
     
     <p class="text-center">
      <span class="tracking-wide text-[#677d5c]">
        
      <strong class="font-bold">ONE LA SALLE.</strong> 
      MANY STORIES.</span>
    </p>
        
        <p class="order-3 w-full lg:order-none lg:w-auto text-center">RCA General Assembly 2026 · La Salle University Ozamiz, Inc.</p>
      
      
      <p class="text-center"><a href="/npcc" class="font-bold hover:underline">Powered By NPCC</a></p>

      
    </footer>

    <dialog ref="photoDialog" class="fixed inset-0 m-auto w-[calc(100vw-32px)] max-w-[960px] overflow-auto rounded-xl border border-[#b8c6aa] bg-[#f7f8f2] p-0 text-[#153c2c] backdrop:bg-[#03180fe6]" aria-labelledby="rca-lightbox-name" @click.self="closePhoto" @close="selectedPost = null" @keydown.left.prevent="movePhoto(-1)" @keydown.right.prevent="movePhoto(1)">
      <div v-if="selectedPost" class="relative">
        <button type="button" class="absolute right-3 top-3 z-10 h-11 w-11 rounded-full border border-white/40 bg-[#10251dcc] text-[28px] leading-none text-white" aria-label="Close photo" @click="closePhoto">×</button>
        <div class="relative bg-[#0b2117]">
          <img :src="selectedPhotoUrls[selectedPhotoIndex]" :alt="`${selectedPost.caption || `Photo by ${selectedPost.display_name}`} (${selectedPhotoIndex + 1} of ${selectedPhotoUrls.length})`" class="block max-h-[70dvh] w-full object-contain" />
          <template v-if="selectedPhotoUrls.length > 1">
            <button type="button" class="absolute left-2 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full bg-[#10251dcc] text-3xl text-white" aria-label="Previous photo" @click="movePhoto(-1)">‹</button>
            <button type="button" class="absolute right-2 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full bg-[#10251dcc] text-3xl text-white" aria-label="Next photo" @click="movePhoto(1)">›</button>
            <span class="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-[#10251dcc] px-3 py-1 text-xs text-white" role="status">{{ selectedPhotoIndex + 1 }} / {{ selectedPhotoUrls.length }}</span>
          </template>
        </div>
        <div v-if="selectedPhotoUrls.length > 1" class="flex gap-2 overflow-x-auto p-3" aria-label="Moment photos">
          <button v-for="(url, index) in selectedPhotoUrls" :key="index" type="button" class="h-14 w-14 shrink-0 overflow-hidden rounded border-2" :class="selectedPhotoIndex === index ? 'border-[#16563c]' : 'border-transparent opacity-60 hover:opacity-100'" :aria-label="`View photo ${index + 1} of ${selectedPhotoUrls.length}`" :aria-pressed="selectedPhotoIndex === index" @click="selectedPhotoIndex = index"><img :src="url" alt="" class="h-full w-full object-cover" /></button>
        </div>
        <div class="p-6"><h2 id="rca-lightbox-name" class="text-lg font-semibold">{{ selectedPost.display_name }}</h2><time :datetime="selectedPost.created_at" class="text-xs text-[#69766c]">{{ postDate(selectedPost.created_at) }} · PHT</time><p class="mt-3.5 whitespace-pre-wrap break-words">{{ selectedPost.caption }}</p><div class="mt-2 flex flex-wrap gap-x-2 gap-y-1"><button v-for="tag in selectedPost.hashtags" :key="tag" type="button" class="max-w-full break-words text-left text-sm font-medium text-[#50774a] hover:underline" @click="filterByTag(tag); closePhoto()">#{{ tag }}</button></div></div>
      </div>
    </dialog>

    <div v-if="photoSettings.authorized && photoSettings.deleteIds.length" class="fixed inset-0 z-[100] flex items-center justify-center bg-[#03180fcc] p-4" @click.self="photoSettings.cancelDelete()" @keydown.esc.stop.prevent="photoSettings.cancelDelete()" @keydown="trapDeleteFocus">
      <section ref="deleteModal" role="alertdialog" tabindex="-1" aria-modal="true" aria-labelledby="rca-delete-title" aria-describedby="rca-delete-description" :aria-busy="photoSettings.saving" class="w-full max-w-md rounded-xl border border-[#dce2d8] bg-white p-6 text-[#153c2c] shadow-2xl">
        <h2 id="rca-delete-title" class="font-serif text-2xl">Delete {{ photoSettings.deleteIds.length === 1 ? 'this moment' : `${photoSettings.deleteIds.length} moments` }}?</h2>
        <p id="rca-delete-description" class="mt-3 text-sm leading-relaxed text-[#63765e]">{{ photoSettings.deleteIds.length === 1 ? 'This moment and all its photos will be removed from the gallery.' : 'These moments and all their photos will be removed from the gallery.' }}</p>
        <p v-if="photoSettings.deleteError" role="alert" class="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ photoSettings.deleteError }}</p>
        <div class="mt-6 flex justify-end gap-3">
          <button ref="deleteCancelButton" type="button" class="min-h-[44px] rounded-lg border border-[#b7c9ac] px-4 text-sm font-semibold" :disabled="photoSettings.saving" @click="photoSettings.cancelDelete()">Cancel</button>
          <button type="button" class="min-h-[44px] rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800" :disabled="photoSettings.saving || photoSettings.loading" @click="photoSettings.confirmDelete()">{{ photoSettings.saving ? 'Deleting…' : 'Delete' }}</button>
        </div>
      </section>
    </div>

    <div class="w-fit mx-auto block text-center ">
      
  
      

  
          <header class="flex items-center justify-center gap-3">
   
      <nav aria-label="RCA navigation" class="flex items-center gap-3 text-sm sm:gap-7">
        <details v-if="signedIn" class="relative py-5">
          <summary class="flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-lg px-1 text-left">
            <img v-if="sessionUser.image" :src="sessionUser.image" alt="" referrerpolicy="no-referrer" class="h-10 w-10 shrink-0 rounded-full border border-[#dce2d8] object-cover" />
            <span v-else aria-hidden="true" class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#e9eee0] font-semibold">{{ initials(sessionUser.name || sessionUser.email || 'Admin') }}</span>
            <span class=" min-w-0"><span class="block max-w-[180px] truncate text-sm font-semibold uppercase">{{ sessionUser.name || 'Signed in' }}</span><span class="block max-w-[200px] truncate text-xs text-[#69766c]">{{ sessionUser.email }}</span></span>
            <span class="sr-only">Account menu</span>
          </summary>
          <div class="  top-full z-20 mt-2 min-w-[220px] rounded-lg border border-[#dce2d8] bg-white p-3 shadow-lg">
            <p class="break-words text-sm font-semibold uppercase">{{ sessionUser.name || 'Signed in' }}</p>
            <p class="mt-1 break-words text-sm text-[#69766c]">{{ sessionUser.email }}</p>
            <button type="button" class="mt-3 min-h-[44px] w-full rounded-lg border border-[#b7c9ac] px-3 text-sm font-semibold hover:bg-[#edf2e7] uppercase text-center" @click="auth.logout({ redirect: false })">

              <i class="fa fa-sign-out text-red-700"></i>
            </button>
          </div>
        </details>
        

              <a v-else href="/api/auth/google?return_to=/rca" class="text-sm hover:underline py-2">

      <i class="fa fa-lock"></i>
    </a>
        
       
      </nav>
    </header>
  
  
  </div>
  </main>
</template>
