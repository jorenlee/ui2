<script setup>
import { ref, computed, onMounted, watch } from "vue";

const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
  rolePermissions: {
    type: Array,
    default: () => [],
  },
});

const emit = defineEmits(["change-view"]);

const config = useRuntimeConfig();
const endpoint = config.public.apiUrl || "";
const { user, init: initAuth } = useAuth();

// Strip query strings / tokens and keep .png, .jpg, .jpeg image URLs only
const cleanURL = (url, fallbackName = "") => {
  if (!url) return "";
  if (typeof url === "string" && (url.startsWith("data:") || url.startsWith("blob:"))) {
    return url;
  }
  let clean = String(url).trim().split(/[?#]/)[0];

  if (fallbackName && typeof fallbackName === "string") {
    const doubleExtMatch = fallbackName.match(/\.(?:png|jpe?g)\.(?:png|jpe?g)$/i);
    if (doubleExtMatch) {
      const lastExt = fallbackName.slice(fallbackName.lastIndexOf("."));
      if (!clean.toLowerCase().endsWith(lastExt.toLowerCase())) {
        clean += lastExt;
      }
    }
  }

  const match = clean.match(/^(.*\.(?:png|jpe?g))/i);
  if (!match) return "";
  clean = match[1];

  if (clean.startsWith("/media/") || clean.startsWith("/static/")) {
    clean = `${String(endpoint).replace(/\/+$/, "")}${clean}`;
  }
  return clean;
};

const getItemImages = (item) => {
  if (!Array.isArray(item?.images)) return [];
  return item.images.map((img) => cleanURL(img)).filter(Boolean);
};

const getMainImage = (item) => {
  const cleanedMain = cleanURL(item?.main_image);
  if (cleanedMain) return cleanedMain;
  return getItemImages(item)[0] || "";
};

const fetchedUserRoles = ref([]);

const hasSuperAdminRole = (roles) =>
  Array.isArray(roles) &&
  roles.some(
    (role) => typeof role === "string" && role.trim().toLowerCase() === "super admin"
  );

const fetchUserRolesFallback = async () => {
  const email = user.value?.email?.trim().toLowerCase();
  if (!email) return;

  if (import.meta.client) {
    try {
      const cached = localStorage.getItem(`sa_current_user_roles_${user.value.email}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) fetchedUserRoles.value = parsed;
      }
    } catch {
      // ignore storage errors
    }
  }

  try {
    const data = await $fetch(
      `${endpoint}/api/cits/role-permissions/list/?email=${encodeURIComponent(email)}`
    );
    if (Array.isArray(data)) {
      const roles = [];
      data.forEach((row) => {
        if (
          row?.email?.trim().toLowerCase() === email &&
          Array.isArray(row.role_filter_permissions)
        ) {
          roles.push(...row.role_filter_permissions);
        }
      });
      if (roles.length > 0) fetchedUserRoles.value = roles;
    }
  } catch {
    // keep cached/prop roles if request fails
  }
};

const isSuperAdmin = computed(() => {
  const email = user.value?.email?.trim().toLowerCase();
  if (!email) return false;

  if (hasSuperAdminRole(fetchedUserRoles.value)) return true;

  const propMatch = (props.rolePermissions || []).find(
    (r) => r?.email?.trim().toLowerCase() === email
  );
  return hasSuperAdminRole(propMatch?.role_filter_permissions);
});

watch(
  () => user.value?.email,
  () => {
    fetchUserRolesFallback();
  }
);

// Active view tab ('inventory' | 'preorders')
const activeTab = ref("inventory");

// Pre-orders state
const preorders = ref([]);
const preorderSummary = ref({
  total_orders: 0,
  pending_count: 0,
  confirmed_count: 0,
  ready_count: 0,
  claimed_count: 0,
  cancelled_count: 0,
  total_revenue: 0,
});
const preorderLoading = ref(false);
const preorderErrorMsg = ref("");
const preorderActionErrorMsg = ref("");
const preorderSearch = ref("");
const preorderStatusFilter = ref("all");
const autoNotifyOnStatusChange = ref(true);
const notifyingOrderId = ref(null);
const activeReceiptOrder = ref(null);

// ---------------- STATE ----------------
const inventoryItems = ref([]);
const summary = ref({
  total_products: 0,
  total_stock_count: 0,
  total_valuation: 0,
  shirt_stock_count: 0,
  non_shirt_stock_count: 0,
});
const loading = ref(false);
const errorMsg = ref("");
const successMsg = ref("");

// Toaster Notification State (replaces browser alert())
const toaster = ref({
  visible: false,
  type: "success", // 'success' | 'error' | 'warning'
  title: "",
  message: "",
});
let toasterTimer = null;

const closeToaster = () => {
  if (toasterTimer) {
    clearTimeout(toasterTimer);
    toasterTimer = null;
  }
  toaster.value.visible = false;
};

const showToast = (type, message, title = "") => {
  if (toasterTimer) {
    clearTimeout(toasterTimer);
    toasterTimer = null;
  }
  const defaultTitles = {
    success: "Success",
    error: "Action Failed",
    warning: "Attention",
  };
  toaster.value = {
    visible: true,
    type,
    title: title || defaultTitles[type] || "Notice",
    message: String(message || ""),
  };
  toasterTimer = setTimeout(() => {
    toaster.value.visible = false;
  }, 4500);
};

// Reusable v-if Confirmation Modal State (replaces browser confirm())
const confirmModal = ref({
  visible: false,
  title: "",
  message: "",
  confirmLabel: "Confirm",
  tone: "danger", // 'danger' | 'amber' | 'emerald'
  loading: false,
  onConfirm: null,
});

const openConfirmModal = ({
  title,
  message,
  confirmLabel = "Confirm",
  tone = "danger",
  onConfirm = null,
}) => {
  confirmModal.value = {
    visible: true,
    title,
    message,
    confirmLabel,
    tone,
    loading: false,
    onConfirm,
  };
};

const closeConfirmModal = () => {
  if (confirmModal.value.loading) return;
  confirmModal.value.visible = false;
  confirmModal.value.onConfirm = null;
};

const executeConfirmModal = async () => {
  if (typeof confirmModal.value.onConfirm !== "function") {
    closeConfirmModal();
    return;
  }
  confirmModal.value.loading = true;
  try {
    await confirmModal.value.onConfirm();
    confirmModal.value.visible = false;
    confirmModal.value.onConfirm = null;
  } finally {
    confirmModal.value.loading = false;
  }
};

const formatApiError = (err, fallback) => {
  const data = err?.data;
  if (typeof data === "string" && data.trim()) return data.trim();
  if (data && typeof data === "object") {
    if (typeof data.error === "string" && data.error) return data.error;
    if (typeof data.detail === "string" && data.detail) return data.detail;
    if (typeof data.message === "string" && data.message) return data.message;
    const parts = Object.entries(data).map(([k, v]) => {
      const msg = Array.isArray(v) ? v.join(", ") : String(v);
      return `${k}: ${msg}`;
    });
    if (parts.length > 0) return parts.join(" | ");
  }
  return fallback;
};

// Multi-select checkboxes & multi-delete state
const selectedItemIds = ref([]);
const bulkDeleting = ref(false);
const selectedPreorderIds = ref([]);
const bulkDeletingPreorders = ref(false);

// Filters & Search
const searchQuery = ref("");
const selectedCategory = ref("All");
const selectedRaceCategory = ref("All");
const selectedItemType = ref("All");

// Categories list
const categoryOptions = [
  "All",
  "Event Shirt",
  "Finisher Shirt",
  "Lanyards",
  "Key Chain",
  "Lanyard with Key Chain",
  "Pet Bandana",
  "Finisher Medals",
  "Other",
];

const raceCategoryOptions = ["All", "1KM", "3KM", "10KM", "20KM", "General"];

// Standard shirt sizes template
const standardSizes = [
  "Kids' Size 7-8",
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "2XL",
  "3XL",
  "4XL",
];

// Modals
const showModal = ref(false);
const isEditing = ref(false);
const saving = ref(false);

const formData = ref({
  id: null,
  name: "",
  category: "Event Shirt",
  race_category: "3KM",
  item_type: "shirt",
  price: 400.0,
  stock_quantity: 0,
  sizes: {},
  images: [],
  description: "",
});

// Image Upload / Add URL state
const newImageUrl = ref("");
const uploadingImage = ref(false);
const fileInputRef = ref(null);

// Lightbox gallery modal
const galleryModal = ref(false);
const activeGalleryItem = ref(null);
const activeImageIndex = ref(0);

// Quick Stock Adjust Modal
const showAdjustModal = ref(false);
const adjustItem = ref(null);
const adjustSize = ref("");
const adjustDelta = ref(0);
const adjustNewQty = ref(null);
const adjusting = ref(false);

// ---------------- API ACTIONS ----------------
const fetchInventory = async () => {
  loading.value = true;
  errorMsg.value = "";
  try {
    const res = await $fetch(`${endpoint}/api/animorun/inventory/`);
    if (res && res.items) {
      inventoryItems.value = res.items;
      if (res.summary) summary.value = res.summary;
    } else if (Array.isArray(res)) {
      inventoryItems.value = res;
    }
    const validIds = new Set(inventoryItems.value.map((i) => i.id));
    selectedItemIds.value = selectedItemIds.value.filter((id) => validIds.has(id));
  } catch (err) {
    console.error("Failed to fetch Animo Run inventory:", err);
    errorMsg.value = "Unable to load inventory. Please check server connection.";
  } finally {
    loading.value = false;
  }
};

onMounted(() => {
  initAuth?.();
  fetchUserRolesFallback();
  fetchInventory();
  fetchPreOrders();
});

// Pre-orders API helpers
const fetchPreOrders = async () => {
  preorderLoading.value = true;
  preorderErrorMsg.value = "";
  try {
    const params = new URLSearchParams();
    if (preorderStatusFilter.value !== "all") {
      params.append("status", preorderStatusFilter.value);
    }
    if (preorderSearch.value.trim()) {
      params.append("search", preorderSearch.value.trim());
    }
    const qs = params.toString() ? `?${params.toString()}` : "";
    const res = await $fetch(`${endpoint}/api/animorun/preorders/${qs}`);
    if (res && res.orders) {
      preorders.value = res.orders;
      if (res.summary) preorderSummary.value = res.summary;
    }
    const validPreorderIds = new Set(preorders.value.map((o) => o.id));
    selectedPreorderIds.value = selectedPreorderIds.value.filter((id) =>
      validPreorderIds.has(id)
    );
  } catch (err) {
    console.error("Failed to fetch pre-orders:", err);
    const statusCode = err?.response?.status || err?.statusCode;
    preorderErrorMsg.value =
      statusCode === 500
        ? "Server error loading pre-orders (ensure database migrations 0022 & 0023 are applied on API server)."
        : "Unable to load pre-orders. Please check API connection and permissions.";
  } finally {
    preorderLoading.value = false;
  }
};

const updatePreOrderStatus = async (order, newStatus) => {
  if (!order?.id || !newStatus || order.status === newStatus) return;
  try {
    const res = await $fetch(`${endpoint}/api/animorun/preorders/${order.id}/`, {
      method: "PATCH",
      body: {
        status: newStatus,
        notify: autoNotifyOnStatusChange.value,
        notify_customer: true,
        notify_admin: true,
      },
    });
    const label = newStatus.replace(/_/g, " ");
    if (res?.notification?.sent) {
      const msg = `Order ${order.order_code} marked as ${label}. Receipt email sent to ${order.customer_email}.`;
      successMsg.value = msg;
      showToast("success", msg, "Status & Email Updated");
    } else if (autoNotifyOnStatusChange.value && res?.notification?.error) {
      const warnMsg = `Order ${order.order_code} updated to ${label}, but email failed: ${res.notification.error}`;
      successMsg.value = `Order ${order.order_code} updated to ${label}.`;
      errorMsg.value = `Status updated, but email notification failed: ${res.notification.error}`;
      showToast("warning", warnMsg, "Status Updated (Email Failed)");
    } else {
      const msg = `Order ${order.order_code} marked as ${label}.`;
      successMsg.value = msg;
      showToast("success", msg, "Status Updated");
    }
    if (activeReceiptOrder.value?.id === order.id && res?.id) {
      activeReceiptOrder.value = res;
    }
    await Promise.all([fetchPreOrders(), fetchInventory()]);
  } catch (err) {
    console.error("Failed to update pre-order status:", err);
    const errText = err?.data?.error || "Could not update pre-order status.";
    errorMsg.value = errText;
    showToast("error", errText, "Status Update Failed");
  }
};

const sendPreOrderReceiptNotification = async (
  order,
  { notifyCustomer = true, notifyAdmin = true } = {}
) => {
  if (!order?.id) return;
  notifyingOrderId.value = order.id;
  errorMsg.value = "";
  preorderActionErrorMsg.value = "";
  try {
    const res = await $fetch(`${endpoint}/api/animorun/preorders/${order.id}/notify/`, {
      method: "POST",
      body: {
        notify_customer: notifyCustomer,
        notify_admin: notifyAdmin,
      },
    });
    const targetText =
      notifyCustomer && notifyAdmin
        ? `${order.customer_email} (BCC: calendar@lsu.edu.ph, animorun@lsu.edu.ph)`
        : notifyCustomer
        ? order.customer_email
        : "calendar@lsu.edu.ph, animorun@lsu.edu.ph";
    const msg = `Receipt notification (${order.status_display || order.status}) sent to ${targetText}.`;
    successMsg.value = msg;
    showToast("success", msg, "Receipt Sent");
    if (res?.order && activeReceiptOrder.value?.id === order.id) {
      activeReceiptOrder.value = res.order;
    }
    await fetchPreOrders();
  } catch (err) {
    const serverMsg =
      err?.data?.notification?.error ||
      err?.data?.message ||
      err?.data?.error ||
      "Failed to send receipt notification email.";
    console.error("Failed to send receipt notification:", serverMsg, err?.data || err);
    errorMsg.value = serverMsg;
    preorderActionErrorMsg.value = serverMsg;
    showToast("error", serverMsg, "Notification Failed");
    if (err?.data?.order && activeReceiptOrder.value?.id === order.id) {
      activeReceiptOrder.value = err.data.order;
    }
    await fetchPreOrders();
  } finally {
    notifyingOrderId.value = null;
  }
};

// Pre-orders multi-selection & multi-delete helpers (v-if Confirmation Modal + Toaster)
const allPreordersSelected = computed(() => {
  if (preorders.value.length === 0) return false;
  return preorders.value.every((order) => selectedPreorderIds.value.includes(order.id));
});

const somePreordersSelected = computed(() => {
  if (preorders.value.length === 0 || allPreordersSelected.value) return false;
  return preorders.value.some((order) => selectedPreorderIds.value.includes(order.id));
});

const toggleSelectAllPreorders = (checked) => {
  const visibleIds = preorders.value.map((order) => order.id);
  if (checked) {
    selectedPreorderIds.value = Array.from(
      new Set([...selectedPreorderIds.value, ...visibleIds])
    );
  } else {
    const visibleSet = new Set(visibleIds);
    selectedPreorderIds.value = selectedPreorderIds.value.filter(
      (id) => !visibleSet.has(id)
    );
  }
};

const togglePreorderSelection = (orderId) => {
  if (selectedPreorderIds.value.includes(orderId)) {
    selectedPreorderIds.value = selectedPreorderIds.value.filter((id) => id !== orderId);
  } else {
    selectedPreorderIds.value = [...selectedPreorderIds.value, orderId];
  }
};

const clearPreorderSelection = () => {
  selectedPreorderIds.value = [];
};

const confirmDeleteSelectedPreorders = () => {
  const count = selectedPreorderIds.value.length;
  if (count === 0) return;

  const selectedCodes = preorders.value
    .filter((o) => selectedPreorderIds.value.includes(o.id))
    .map((o) => o.order_code)
    .slice(0, 4);
  const moreCount = count - selectedCodes.length;
  const previewText =
    selectedCodes.length > 0
      ? `${selectedCodes.join(", ")}${moreCount > 0 ? `, and ${moreCount} more` : ""}`
      : `${count} selected pre-order(s)`;

  openConfirmModal({
    title: `Delete ${count} Pre-Order${count === 1 ? "" : "s"}?`,
    message: `Are you sure you want to delete ${previewText}? Deducted stock from non-cancelled orders will be restored automatically. This cannot be undone.`,
    confirmLabel: `Delete ${count} Order${count === 1 ? "" : "s"}`,
    tone: "danger",
    onConfirm: async () => {
      bulkDeletingPreorders.value = true;
      const targets = [...selectedPreorderIds.value];
      try {
        const results = await Promise.allSettled(
          targets.map((id) =>
            $fetch(`${endpoint}/api/animorun/preorders/${id}/`, {
              method: "DELETE",
            })
          )
        );
        const deletedCount = results.filter((r) => r.status === "fulfilled").length;
        const failedCount = targets.length - deletedCount;

        if (
          activeReceiptOrder.value &&
          targets.includes(activeReceiptOrder.value.id)
        ) {
          activeReceiptOrder.value = null;
        }
        selectedPreorderIds.value = [];
        await Promise.all([fetchPreOrders(), fetchInventory()]);

        if (failedCount === 0) {
          const msg = `Deleted ${deletedCount} pre-order${deletedCount === 1 ? "" : "s"} and restored any active reserved stock.`;
          successMsg.value = msg;
          showToast("success", msg, "Pre-Orders Deleted");
          setTimeout(() => {
            successMsg.value = "";
          }, 3500);
        } else {
          showToast(
            "warning",
            `Deleted ${deletedCount} pre-order(s), but ${failedCount} could not be deleted.`,
            "Partial Delete"
          );
        }
      } catch (err) {
        console.error("Pre-order bulk delete error:", err);
        showToast(
          "error",
          formatApiError(err, "Failed to delete selected pre-orders."),
          "Delete Failed"
        );
      } finally {
        bulkDeletingPreorders.value = false;
      }
    },
  });
};

const openReceiptModal = (order) => {
  activeReceiptOrder.value = order;
};

const preorderStatusBadgeClass = (st) => {
  switch (st) {
    case "confirmed":
      return "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300";
    case "ready_for_pickup":
      return "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300";
    case "claimed":
      return "bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300";
    case "cancelled":
      return "bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300";
    default:
      return "bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300";
  }
};

// ---------------- FILTERED COMPUTED ----------------
const filteredItems = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  return inventoryItems.value.filter((item) => {
    // Category filter
    if (
      selectedCategory.value !== "All" &&
      item.category !== selectedCategory.value
    ) {
      return false;
    }

    // Race category filter
    if (
      selectedRaceCategory.value !== "All" &&
      item.race_category !== selectedRaceCategory.value
    ) {
      return false;
    }

    // Item type filter
    if (
      selectedItemType.value !== "All" &&
      item.item_type !== selectedItemType.value
    ) {
      return false;
    }

    // Text search
    if (!query) return true;
    const nameMatch = item.name?.toLowerCase().includes(query);
    const catMatch = item.category?.toLowerCase().includes(query);
    const raceMatch = item.race_category?.toLowerCase().includes(query);
    const descMatch = item.description?.toLowerCase().includes(query);
    const sizesMatch =
      item.sizes &&
      Object.keys(item.sizes).some((s) => s.toLowerCase().includes(query));

    return nameMatch || catMatch || raceMatch || descMatch || sizesMatch;
  });
});

// Checkbox multi-selection helpers for filtered items
const allFilteredSelected = computed(() => {
  if (filteredItems.value.length === 0) return false;
  return filteredItems.value.every((item) => selectedItemIds.value.includes(item.id));
});

const someFilteredSelected = computed(() => {
  if (filteredItems.value.length === 0 || allFilteredSelected.value) return false;
  return filteredItems.value.some((item) => selectedItemIds.value.includes(item.id));
});

const toggleSelectAll = (checked) => {
  const visibleIds = filteredItems.value.map((item) => item.id);
  if (checked) {
    const merged = new Set([...selectedItemIds.value, ...visibleIds]);
    selectedItemIds.value = Array.from(merged);
  } else {
    const visibleSet = new Set(visibleIds);
    selectedItemIds.value = selectedItemIds.value.filter((id) => !visibleSet.has(id));
  }
};

const toggleItemSelection = (itemId) => {
  if (selectedItemIds.value.includes(itemId)) {
    selectedItemIds.value = selectedItemIds.value.filter((id) => id !== itemId);
  } else {
    selectedItemIds.value = [...selectedItemIds.value, itemId];
  }
};

const clearSelection = () => {
  selectedItemIds.value = [];
};

// Dynamic stats computed from filtered items
const stats = computed(() => {
  const list = inventoryItems.value;
  let totalStock = 0;
  let totalVal = 0;
  let shirts = 0;
  let accessories = 0;

  list.forEach((i) => {
    const stock = Number(i.total_stock || i.stock_quantity || 0);
    const price = Number(i.price || 0);
    totalStock += stock;
    totalVal += stock * price;
    if (i.item_type === "shirt") {
      shirts += stock;
    } else {
      accessories += stock;
    }
  });

  return {
    totalItems: list.length,
    totalStock,
    totalValuation: totalVal,
    shirtsCount: shirts,
    accessoriesCount: accessories,
  };
});

// ---------------- ITEM FORM OPERATIONS ----------------
const openAddModal = () => {
  isEditing.value = false;
  formData.value = {
    id: null,
    name: "",
    category: "Event Shirt",
    race_category: "3KM",
    item_type: "shirt",
    price: 400.0,
    stock_quantity: 0,
    sizes: {
      "Kids' Size 7-8": 0,
      XXS: 0,
      XS: 0,
      S: 0,
      M: 0,
      L: 0,
      XL: 0,
      "2XL": 0,
      "3XL": 0,
      "4XL": 0,
    },
    images: [],
    description: "",
  };
  newImageUrl.value = "";
  showModal.value = true;
};

const openEditModal = (item) => {
  isEditing.value = true;
  formData.value = {
    id: item.id,
    name: item.name || "",
    category: item.category || "General",
    race_category: item.race_category || "",
    item_type: item.item_type || "standard",
    price: Number(item.price || 0),
    stock_quantity: Number(item.stock_quantity || 0),
    sizes: item.sizes ? { ...item.sizes } : {},
    images: getItemImages(item),
    description: item.description || "",
  };

  // If shirt but sizes empty, populate standard sizes
  if (
    formData.value.item_type === "shirt" &&
    Object.keys(formData.value.sizes).length === 0
  ) {
    standardSizes.forEach((sz) => {
      formData.value.sizes[sz] = 0;
    });
  }

  newImageUrl.value = "";
  showModal.value = true;
};

const closeModal = () => {
  showModal.value = false;
  newImageUrl.value = "";
};

// Image management in form (.png, .jpg, .jpeg only)
const addImageUrl = () => {
  const raw = newImageUrl.value.trim();
  if (!raw) return;
  const cleaned = cleanURL(raw);
  if (!cleaned) {
    showToast("error", "Only .png, .jpg, or .jpeg image URLs are allowed.", "Invalid Image URL");
    return;
  }
  if (!Array.isArray(formData.value.images)) {
    formData.value.images = [];
  }
  formData.value.images.push(cleaned);
  newImageUrl.value = "";
};

const removeImage = (index) => {
  formData.value.images.splice(index, 1);
};

const setAsMainImage = (index) => {
  if (index <= 0 || index >= formData.value.images.length) return;
  const item = formData.value.images.splice(index, 1)[0];
  formData.value.images.unshift(item);
};

const handleFileUpload = async (event) => {
  const files = event.target.files;
  if (!files || files.length === 0) return;

  uploadingImage.value = true;
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!/\.(?:png|jpe?g)$/i.test(file.name || "")) {
        showToast("warning", `"${file.name}" skipped. Only .png, .jpg, or .jpeg images are allowed.`, "Unsupported File");
        continue;
      }
      const form = new FormData();
      form.append("file", file);

      const res = await $fetch(`${endpoint}/api/animorun/upload/`, {
        method: "POST",
        body: form,
      });

      if (res && res.url) {
        const cleanedUrl = cleanURL(res.url, file.name);
        if (!cleanedUrl) {
          showToast("error", `Uploaded URL for "${file.name}" is not a valid .png, .jpg, or .jpeg image.`, "Invalid Image");
          continue;
        }
        if (!Array.isArray(formData.value.images)) {
          formData.value.images = [];
        }
        formData.value.images.push(cleanedUrl);
      }
    }
  } catch (err) {
    console.error("Image upload failed:", err);
    showToast("error", "Image upload failed. You can paste the direct image URL instead.", "Upload Failed");
  } finally {
    uploadingImage.value = false;
    if (fileInputRef.value) fileInputRef.value.value = "";
  }
};

// Size helper for shirts in modal
const newCustomSizeName = ref("");
const addCustomSize = () => {
  const sz = newCustomSizeName.value.trim();
  if (!sz) return;
  if (!formData.value.sizes) formData.value.sizes = {};
  if (formData.value.sizes[sz] === undefined) {
    formData.value.sizes[sz] = 0;
  }
  newCustomSizeName.value = "";
};

const removeSize = (sz) => {
  delete formData.value.sizes[sz];
};

const modalCalculatedTotalStock = computed(() => {
  if (formData.value.item_type === "shirt") {
    let sum = 0;
    if (formData.value.sizes) {
      Object.values(formData.value.sizes).forEach((val) => {
        sum += Number(val) || 0;
      });
    }
    return sum;
  }
  return Number(formData.value.stock_quantity) || 0;
});

// Save Item
const saveItem = async () => {
  if (!formData.value.name.trim()) {
    showToast("warning", "Please enter a merchandise name.", "Missing Name");
    return;
  }

  saving.value = true;
  try {
    const normalizedSizes = {};
    if (formData.value.item_type === "shirt" && formData.value.sizes) {
      Object.entries(formData.value.sizes).forEach(([sz, qty]) => {
        normalizedSizes[sz] = Math.max(0, Math.round(Number(qty) || 0));
      });
    }

    const shirtTotal = Object.values(normalizedSizes).reduce((acc, n) => acc + n, 0);

    const payload = {
      name: formData.value.name.trim(),
      category: String(formData.value.category || "General"),
      race_category: String(formData.value.race_category ?? ""),
      item_type: formData.value.item_type || "standard",
      price: Number((Number(formData.value.price) || 0).toFixed(2)),
      images: (formData.value.images || []).map((img) => cleanURL(img)).filter(Boolean),
      description: String(formData.value.description ?? ""),
    };

    if (payload.item_type === "shirt") {
      payload.sizes = normalizedSizes;
      payload.stock_quantity = shirtTotal;
    } else {
      payload.sizes = {};
      payload.stock_quantity = Math.max(
        0,
        Math.round(Number(formData.value.stock_quantity) || 0)
      );
    }

    if (isEditing.value && formData.value.id) {
      await $fetch(`${endpoint}/api/animorun/inventory/${formData.value.id}/`, {
        method: "PATCH",
        body: payload,
      });
      const msg = `Updated "${payload.name}" successfully.`;
      successMsg.value = msg;
      showToast("success", msg, "Item Updated");
    } else {
      await $fetch(`${endpoint}/api/animorun/inventory/`, {
        method: "POST",
        body: payload,
      });
      const msg = `Created "${payload.name}" successfully.`;
      successMsg.value = msg;
      showToast("success", msg, "Item Created");
    }

    closeModal();
    await fetchInventory();
    setTimeout(() => {
      successMsg.value = "";
    }, 4000);
  } catch (err) {
    console.error("Save error:", err?.data || err);
    showToast(
      "error",
      formatApiError(err, "Failed to save inventory item. Check your inputs."),
      "Save Failed"
    );
  } finally {
    saving.value = false;
  }
};

// Multi-Delete Selected Items (v-if Confirmation Modal + Toaster)
const confirmDeleteSelected = () => {
  const count = selectedItemIds.value.length;
  if (count === 0) return;

  const selectedNames = inventoryItems.value
    .filter((i) => selectedItemIds.value.includes(i.id))
    .map((i) => i.name)
    .slice(0, 4);
  const moreCount = count - selectedNames.length;
  const previewText =
    selectedNames.length > 0
      ? `${selectedNames.join(", ")}${moreCount > 0 ? `, and ${moreCount} more` : ""}`
      : `${count} selected item(s)`;

  openConfirmModal({
    title: `Delete ${count} Merchandise Item${count === 1 ? "" : "s"}?`,
    message: `Are you sure you want to permanently remove ${previewText}? This action cannot be undone.`,
    confirmLabel: `Delete ${count} Item${count === 1 ? "" : "s"}`,
    tone: "danger",
    onConfirm: async () => {
      bulkDeleting.value = true;
      const targets = [...selectedItemIds.value];
      try {
        const results = await Promise.allSettled(
          targets.map((id) =>
            $fetch(`${endpoint}/api/animorun/inventory/${id}/?hard=1`, {
              method: "DELETE",
            })
          )
        );
        const deletedCount = results.filter((r) => r.status === "fulfilled").length;
        const failedCount = targets.length - deletedCount;

        selectedItemIds.value = [];
        await fetchInventory();

        if (failedCount === 0) {
          const msg = `Deleted ${deletedCount} merchandise item${deletedCount === 1 ? "" : "s"}.`;
          successMsg.value = msg;
          showToast("success", msg, "Items Deleted");
          setTimeout(() => {
            successMsg.value = "";
          }, 3500);
        } else {
          showToast(
            "warning",
            `Deleted ${deletedCount} item(s), but ${failedCount} could not be deleted.`,
            "Partial Delete"
          );
        }
      } catch (err) {
        console.error("Bulk delete error:", err);
        showToast(
          "error",
          formatApiError(err, "Failed to delete selected items."),
          "Delete Failed"
        );
      } finally {
        bulkDeleting.value = false;
      }
    },
  });
};

// Seed / Re-sync bookstore handover data (v-if Confirmation Modal + Toaster)
const seedBookstoreData = () => {
  openConfirmModal({
    title: "Re-sync Bookstore Handover Records?",
    message:
      "This will ensure all official shirts, lanyards, keychains, and pet bandanas are loaded into inventory.",
    confirmLabel: "Re-sync Data",
    tone: "amber",
    onConfirm: async () => {
      loading.value = true;
      try {
        const res = await $fetch(`${endpoint}/api/animorun/inventory/seed/`, {
          method: "POST",
          body: { force: true },
        });
        const msg = res?.message || "Bookstore inventory loaded successfully!";
        successMsg.value = msg;
        showToast("success", msg, "Bookstore Re-synced");
        await fetchInventory();
      } catch (err) {
        console.error("Seed error:", err);
        showToast(
          "error",
          formatApiError(err, "Failed to seed bookstore data."),
          "Re-sync Failed"
        );
      } finally {
        loading.value = false;
      }
    },
  });
};

// ---------------- QUICK STOCK ADJUST ----------------
const openAdjustModal = (item, preferredSize = null) => {
  adjustItem.value = item;
  adjustDelta.value = 0;
  adjustNewQty.value = null;

  if (item.item_type === "shirt") {
    const sizes = item.sizes ? Object.keys(item.sizes) : [];
    adjustSize.value =
      preferredSize || (sizes.length > 0 ? sizes[0] : "M");
    adjustNewQty.value = item.sizes ? item.sizes[adjustSize.value] || 0 : 0;
  } else {
    adjustSize.value = "";
    adjustNewQty.value = item.stock_quantity || 0;
  }

  showAdjustModal.value = true;
};

const onAdjustSizeChange = () => {
  if (adjustItem.value && adjustItem.value.sizes) {
    adjustNewQty.value = adjustItem.value.sizes[adjustSize.value] || 0;
  }
};

const applyStockAdjust = async () => {
  if (!adjustItem.value) return;
  adjusting.value = true;

  try {
    const payload = {};
    if (adjustItem.value.item_type === "shirt") {
      payload.size = adjustSize.value;
      if (adjustNewQty.value !== null) {
        payload.new_quantity = Number(adjustNewQty.value);
      } else {
        payload.delta = Number(adjustDelta.value) || 0;
      }
    } else {
      if (adjustNewQty.value !== null) {
        payload.new_quantity = Number(adjustNewQty.value);
      } else {
        payload.delta = Number(adjustDelta.value) || 0;
      }
    }

    await $fetch(
      `${endpoint}/api/animorun/inventory/${adjustItem.value.id}/adjust-stock/`,
      {
        method: "POST",
        body: payload,
      }
    );

    const itemName = adjustItem.value.name;
    showAdjustModal.value = false;
    await fetchInventory();
    showToast("success", `Updated stock for "${itemName}".`, "Stock Adjusted");
  } catch (err) {
    console.error("Adjust stock error:", err);
    showToast(
      "error",
      formatApiError(err, "Could not adjust stock."),
      "Adjustment Failed"
    );
  } finally {
    adjusting.value = false;
  }
};

// ---------------- IMAGE GALLERY LIGHTBOX ----------------
const openGallery = (item, initialIdx = 0) => {
  const cleanedImages = getItemImages(item);
  activeGalleryItem.value = {
    ...item,
    images: cleanedImages,
  };
  activeImageIndex.value = initialIdx < cleanedImages.length ? initialIdx : 0;
  galleryModal.value = true;
};

const closeGallery = () => {
  galleryModal.value = false;
  activeGalleryItem.value = null;
  activeImageIndex.value = 0;
};

// Format currency
const formatMoney = (val) => {
  const num = Number(val) || 0;
  return "₱" + num.toLocaleString("en-PH", { minimumFractionDigits: 2 });
};
</script>

<template>
  <div
    :class="[
      'p-4 mx-auto space-y-6',
      darkMode ? 'text-gray-100' : 'text-slate-800',
    ]"
  >
    <!-- TOP HEADER & CONTROLS -->
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="text-xs font-bold text-emerald-600 hover:text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer border-0 bg-transparent p-0"
            @click="emit('change-view', 'Menu')"
          >
            <i class="fa fa-arrow-left"></i> Back to Dashboard
          </button>
        </div>
        <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-emerald-800 dark:text-emerald-400 mt-1 flex items-center gap-2.5">
          <i class="fa fa-boxes-stacked text-xl sm:text-2xl text-emerald-700 dark:text-emerald-400"></i>
          Animo Run Merchandise Inventory
        </h1>
      </div>

      <!-- Action Buttons -->
      <div class="flex flex-wrap items-center gap-2.5">
        <button
          v-if="isSuperAdmin"
          type="button"
          class="px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 text-slate-700 dark:text-gray-200 hover:bg-slate-50 dark:hover:bg-gray-700 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
          @click="seedBookstoreData"
          title="Load official bookstore turnover data (Shirts, Lanyards, Keychains, Medals)"
        >
          <i class="fa fa-database text-amber-500"></i>
          <span>Re-sync Bookstore Data</span>
        </button>

        <button
          v-if="isSuperAdmin"
          type="button"
          class="px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 text-slate-700 dark:text-gray-200 hover:bg-slate-50 dark:hover:bg-gray-700 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
          @click="fetchInventory"
          :disabled="loading"
        >
          <i :class="['fa fa-rotate-right', loading && 'fa-spin text-emerald-600']"></i>
          <span>Refresh</span>
        </button>

        <button
          type="button"
          class="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white transition-all shadow-md hover:shadow-lg flex items-center gap-1.5 cursor-pointer border-0"
          @click="openAddModal"
        >
          <i class="fa fa-plus"></i>
          <span>Add Merchandise</span>
        </button>
      </div>
    </div>

    <!-- NOTIFICATION BANNERS -->
    <div
      v-if="successMsg"
      class="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between"
    >
      <div class="flex items-center gap-2">
        <i class="fa fa-circle-check text-emerald-600 text-sm"></i>
        <span>{{ successMsg }}</span>
      </div>
      <button
        type="button"
        class="text-emerald-600 hover:text-emerald-800 cursor-pointer border-0 bg-transparent"
        @click="successMsg = ''"
      >
        <i class="fa fa-times"></i>
      </button>
    </div>

    <div
      v-if="errorMsg"
      class="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center justify-between"
    >
      <div class="flex items-center gap-2">
        <i class="fa fa-triangle-exclamation text-rose-600 text-sm"></i>
        <span>{{ errorMsg }}</span>
      </div>
      <button
        type="button"
        class="text-rose-600 hover:text-rose-800 cursor-pointer border-0 bg-transparent"
        @click="errorMsg = ''"
      >
        <i class="fa fa-times"></i>
      </button>
    </div>

    <!-- STATS KPI CARDS -->
    <div class="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
      <div
        class="p-4 rounded-2xl border transition-all shadow-xs"
        :class="
          darkMode
            ? 'bg-gray-800/90 border-gray-700 text-gray-200'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Products</span>
          <i class="fa fa-tag text-emerald-600 dark:text-emerald-400 text-sm"></i>
        </div>
        <div class="text-2xl font-black mt-1 text-slate-900 dark:text-white">
          {{ stats.totalItems }}
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">Active merchandise types</div>
      </div>

      <div
        class="p-4 rounded-2xl border transition-all shadow-xs"
        :class="
          darkMode
            ? 'bg-gray-800/90 border-gray-700 text-gray-200'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Stock</span>
          <i class="fa fa-cubes text-emerald-600 dark:text-emerald-400 text-sm"></i>
        </div>
        <div class="text-2xl font-black mt-1 text-emerald-700 dark:text-emerald-400">
          {{ stats.totalStock.toLocaleString() }}
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">Total units on hand</div>
      </div>

      <div
        class="p-4 rounded-2xl border transition-all shadow-xs"
        :class="
          darkMode
            ? 'bg-gray-800/90 border-gray-700 text-gray-200'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Value</span>
          <i class="fa fa-coins text-amber-500 text-sm"></i>
        </div>
        <div class="text-2xl font-black mt-1 text-amber-600 dark:text-amber-400">
          {{ formatMoney(stats.totalValuation) }}
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">Estimated retail value</div>
      </div>

      <div
        class="p-4 rounded-2xl border transition-all shadow-xs"
        :class="
          darkMode
            ? 'bg-gray-800/90 border-gray-700 text-gray-200'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Event Shirts</span>
          <i class="fa fa-shirt text-blue-500 text-sm"></i>
        </div>
        <div class="text-2xl font-black mt-1 text-blue-600 dark:text-blue-400">
          {{ stats.shirtsCount.toLocaleString() }}
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">3KM, 10KM, 20KM, 1KM</div>
      </div>

      <div
        class="p-4 rounded-2xl border transition-all shadow-xs col-span-2 sm:col-span-1"
        :class="
          darkMode
            ? 'bg-gray-800/90 border-gray-700 text-gray-200'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Medals &amp; Others</span>
          <i class="fa fa-medal text-purple-500 text-sm"></i>
        </div>
        <div class="text-2xl font-black mt-1 text-purple-600 dark:text-purple-400">
          {{ stats.accessoriesCount.toLocaleString() }}
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">Lanyards, keychains, etc.</div>
      </div>
    </div>

    <!-- VIEW TABS -->
    <div class="flex flex-wrap items-center gap-2 border-b pb-3" :class="darkMode ? 'border-gray-700' : 'border-slate-200'">
      <button
        type="button"
        @click="activeTab = 'inventory'"
        class="px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-2"
        :class="
          activeTab === 'inventory'
            ? 'bg-emerald-700 text-white shadow-sm'
            : darkMode
            ? 'bg-gray-800 text-gray-300 hover:bg-gray-700'
            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
        "
      >
        <i class="fa fa-boxes-stacked"></i>
        <span>Merchandise Stock ({{ inventoryItems.length }})</span>
      </button>

      <button
        type="button"
        @click="activeTab = 'preorders'; fetchPreOrders()"
        class="px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-2"
        :class="
          activeTab === 'preorders'
            ? 'bg-emerald-700 text-white shadow-sm'
            : darkMode
            ? 'bg-gray-800 text-gray-300 hover:bg-gray-700'
            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
        "
      >
        <i class="fa fa-bag-shopping"></i>
        <span>Online Pre-Orders ({{ preorderSummary.total_orders || preorders.length }})</span>
        <span
          v-if="preorderSummary.pending_count > 0"
          class="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-slate-900"
        >
          {{ preorderSummary.pending_count }} pending
        </span>
      </button>
    </div>

    <template v-if="activeTab === 'inventory'">
    <!-- FILTER & SEARCH BAR -->
    <div
      class="p-4 rounded-2xl border transition-all shadow-xs flex flex-col md:flex-row gap-3.5 md:items-center justify-between"
      :class="
        darkMode
          ? 'bg-gray-800/90 border-gray-700'
          : 'bg-white border-slate-200'
      "
    >
      <!-- Search Input -->
      <div class="relative flex-1 min-w-[240px]">
        <i
          class="fa fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"
        ></i>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search by merchandise name, category, size..."
          class="w-full pl-9 pr-3.5 py-2 rounded-xl text-xs border outline-none transition-all"
          :class="
            darkMode
              ? 'bg-gray-900 border-gray-700 text-gray-100 focus:border-emerald-500'
              : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white focus:border-emerald-600'
          "
        />
        <button
          v-if="searchQuery"
          type="button"
          class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer border-0 bg-transparent"
          @click="searchQuery = ''"
        >
          <i class="fa fa-times"></i>
        </button>
      </div>

      <!-- Filters -->
      <div class="flex flex-wrap items-center gap-2.5">
        <!-- Category Filter -->
        <div class="flex items-center gap-1.5 text-xs">
          <span class="text-slate-400 font-semibold text-[11px]">Category:</span>
          <select
            v-model="selectedCategory"
            class="px-2.5 py-2 rounded-xl text-xs border outline-none transition-colors cursor-pointer"
            :class="
              darkMode
                ? 'bg-gray-900 border-gray-700 text-gray-100'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            "
          >
            <option v-for="c in categoryOptions" :key="c" :value="c">
              {{ c }}
            </option>
          </select>
        </div>

        <!-- Race Category Filter -->
        <div class="flex items-center gap-1.5 text-xs">
          <span class="text-slate-400 font-semibold text-[11px]">Distance:</span>
          <select
            v-model="selectedRaceCategory"
            class="px-2.5 py-2 rounded-xl text-xs border outline-none transition-colors cursor-pointer"
            :class="
              darkMode
                ? 'bg-gray-900 border-gray-700 text-gray-100'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            "
          >
            <option v-for="rc in raceCategoryOptions" :key="rc" :value="rc">
              {{ rc }}
            </option>
          </select>
        </div>

        <!-- Type Filter -->
        <div class="flex items-center gap-1.5 text-xs">
          <span class="text-slate-400 font-semibold text-[11px]">Type:</span>
          <select
            v-model="selectedItemType"
            class="px-2.5 py-2 rounded-xl text-xs border outline-none transition-colors cursor-pointer"
            :class="
              darkMode
                ? 'bg-gray-900 border-gray-700 text-gray-100'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            "
          >
            <option value="All">All Types</option>
            <option value="shirt">Shirts / Apparel</option>
            <option value="standard">Standard Merchandise</option>
          </select>
        </div>
      </div>
    </div>

    <!-- BULK SELECTION ACTION BAR (Inventory) -->
    <div
      v-if="selectedItemIds.length > 0"
      class="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 shadow-xs transition-all"
      :class="
        darkMode
          ? 'bg-rose-950/40 border-rose-800/80 text-rose-100'
          : 'bg-rose-50 border-rose-200 text-rose-900'
      "
    >
      <div class="flex items-center gap-2.5 text-xs font-bold">
        <span class="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-black">
          {{ selectedItemIds.length }}
        </span>
        <span>
          merchandise item{{ selectedItemIds.length === 1 ? "" : "s" }} selected
        </span>
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors"
          :class="
            darkMode
              ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          "
          @click="clearSelection"
        >
          Clear Selection
        </button>
        <button
          type="button"
          :disabled="bulkDeleting"
          class="px-3.5 py-1.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white cursor-pointer border-0 flex items-center gap-1.5 shadow-sm disabled:opacity-50"
          @click="confirmDeleteSelected"
        >
          <i :class="['fa', bulkDeleting ? 'fa-spinner fa-spin' : 'fa-trash']"></i>
          <span>Delete Selected ({{ selectedItemIds.length }})</span>
        </button>
      </div>
    </div>

    <!-- MAIN INVENTORY TABLE -->
    <div
      class="rounded-2xl border overflow-hidden shadow-xs"
      :class="
        darkMode
          ? 'bg-gray-800/90 border-gray-700'
          : 'bg-white border-slate-200'
      "
    >
      <!-- Loading State -->
      <div v-if="loading" class="p-12 text-center text-xs text-slate-400">
        <i class="fa fa-spinner fa-spin text-2xl text-emerald-600 mb-2"></i>
        <div>Loading merchandise inventory...</div>
      </div>

      <!-- Empty State -->
      <div
        v-else-if="filteredItems.length === 0"
        class="p-12 text-center text-xs text-slate-400 space-y-3"
      >
        <div class="w-16 h-16 mx-auto rounded-full bg-slate-100 dark:bg-gray-700 flex items-center justify-center text-slate-400 text-2xl">
          <i class="fa fa-box-open"></i>
        </div>
        <div class="font-bold text-sm text-slate-600 dark:text-gray-300">
          No inventory items match your criteria
        </div>
        <p class="max-w-md mx-auto text-slate-400">
          Try clearing your search or filters, or click "Add Merchandise" or "Re-sync Bookstore Data".
        </p>
        <div class="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            class="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white cursor-pointer border-0"
            @click="openAddModal"
          >
            <i class="fa fa-plus mr-1"></i> Add New Item
          </button>
          <button
            v-if="isSuperAdmin"
            type="button"
            class="px-4 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-slate-700 dark:text-gray-200 cursor-pointer"
            @click="seedBookstoreData"
          >
            <i class="fa fa-database mr-1"></i> Load Bookstore Data
          </button>
        </div>
      </div>

      <!-- Table -->
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-xs border-collapse">
          <thead>
            <tr
              class="border-b uppercase text-[10px] tracking-wider font-black select-none"
              :class="
                darkMode
                  ? 'bg-gray-900/60 border-gray-700 text-gray-400'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
              "
            >
              <th class="py-3.5 px-3 w-10 text-center">
                <input
                  type="checkbox"
                  :checked="allFilteredSelected"
                  :indeterminate.prop="someFilteredSelected"
                  aria-label="Select all visible inventory items"
                  class="w-4 h-4 rounded accent-emerald-700 cursor-pointer align-middle"
                  @change="toggleSelectAll($event.target.checked)"
                />
              </th>
              <th class="py-3.5 px-4 w-12 text-center">#</th>
              <th class="py-3.5 px-4 w-28">Image Gallery</th>
              <th class="py-3.5 px-4">Merchandise &amp; Category</th>
              <th class="py-3.5 px-4 w-28 text-right">Selling Price</th>
              <th class="py-3.5 px-4">Stock Breakdown &amp; Sizes</th>
              <th class="py-3.5 px-4 w-24 text-center">Total Stock</th>
              <th class="py-3.5 px-4 w-28 text-center">Actions</th>
            </tr>
          </thead>
          <tbody
            class="divide-y"
            :class="darkMode ? 'divide-gray-700/60' : 'divide-slate-100'"
          >
            <tr
              v-for="(item, idx) in filteredItems"
              :key="item.id"
              class="transition-colors group"
              :class="[
                darkMode ? 'hover:bg-gray-750/50' : 'hover:bg-emerald-50/30',
                selectedItemIds.includes(item.id)
                  ? darkMode
                    ? 'bg-emerald-950/30'
                    : 'bg-emerald-50/60'
                  : '',
              ]"
            >
              <!-- Checkbox Column -->
              <td class="py-3.5 px-3 text-center align-top">
                <input
                  type="checkbox"
                  :checked="selectedItemIds.includes(item.id)"
                  :aria-label="`Select ${item.name}`"
                  class="w-4 h-4 rounded accent-emerald-700 cursor-pointer mt-1"
                  @change="toggleItemSelection(item.id)"
                />
              </td>

              <!-- ID Column -->
              <td class="py-3.5 px-4 text-center align-top">
                <span
                  class="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md"
                  :class="
                    darkMode
                      ? 'bg-gray-900 text-emerald-400'
                      : 'bg-slate-100 text-emerald-800'
                  "
                >
                  #{{ item.id }}
                </span>
              </td>

              <!-- Image Array Column -->
              <td class="py-3.5 px-4 align-top">
                <div class="relative w-20 group/img">
                  <!-- Main Image Thumbnail -->
                  <div
                    class="w-20 h-20 rounded-xl overflow-hidden border shadow-xs relative cursor-pointer bg-slate-50 dark:bg-gray-900 flex items-center justify-center"
                    :class="
                      darkMode ? 'border-gray-700' : 'border-slate-200'
                    "
                    @click="
                      getItemImages(item).length > 0
                        ? openGallery(item, 0)
                        : openEditModal(item)
                    "
                  >
                    <img
                      v-if="getMainImage(item)"
                      :src="getMainImage(item)"
                      :alt="item.name"
                      class="w-full h-full object-cover group-hover/img:scale-105 transition-transform"
                    />
                    <div
                      v-else
                      class="text-center p-2 text-slate-300 dark:text-gray-600"
                    >
                      <i class="fa fa-image text-2xl"></i>
                      <div class="text-[9px] mt-1 font-semibold">No Image</div>
                    </div>

                    <!-- Gallery count badge -->
                    <span
                      v-if="getItemImages(item).length > 1"
                      class="absolute bottom-1 right-1 bg-black/75 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-1 backdrop-blur-xs"
                      title="Multiple product angles available"
                    >
                      <i class="fa fa-camera text-[8px]"></i>
                      <span>{{ getItemImages(item).length }}</span>
                    </span>
                  </div>

                  <!-- Angle thumbnails preview strip if multiple images -->
                  <div
                    v-if="getItemImages(item).length > 1"
                    class="flex gap-1 mt-1.5 overflow-x-auto"
                  >
                    <div
                      v-for="(img, imgIdx) in getItemImages(item).slice(0, 3)"
                      :key="imgIdx"
                      class="w-6 h-6 rounded-md border overflow-hidden shrink-0 cursor-pointer hover:border-emerald-500"
                      :class="
                        imgIdx === 0
                          ? 'border-emerald-600 ring-1 ring-emerald-500'
                          : 'border-slate-200 dark:border-gray-700'
                      "
                      @click="openGallery(item, imgIdx)"
                      :title="imgIdx === 0 ? 'Main Image' : `Angle ${imgIdx + 1}`"
                    >
                      <img :src="cleanURL(img)" class="w-full h-full object-cover" />
                    </div>
                    <span
                      v-if="getItemImages(item).length > 3"
                      class="text-[9px] text-slate-400 self-center font-bold"
                    >
                      +{{ getItemImages(item).length - 3 }}
                    </span>
                  </div>
                </div>
              </td>

              <!-- Merchandise Name & Meta -->
              <td class="py-3.5 px-4 align-top">
                <div class="space-y-1">
                  <div class="font-bold text-sm text-slate-900 dark:text-white">
                    {{ item.name }}
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <!-- Category Badge -->
                    <span
                      class="px-2 py-0.5 rounded-md text-[10px] font-bold"
                      :class="
                        item.item_type === 'shirt'
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                          : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      "
                    >
                      {{ item.category }}
                    </span>

                    <!-- Distance Badge -->
                    <span
                      v-if="item.race_category"
                      class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                    >
                      {{ item.race_category }}
                    </span>

                    <!-- Item Type indicator -->
                    <span
                      class="text-[10px] text-slate-400 font-medium"
                    >
                      {{ item.item_type === 'shirt' ? 'T-Shirt (Sized)' : 'Merchandise Item' }}
                    </span>
                  </div>

                  <p
                    v-if="item.description"
                    class="text-[11px] text-slate-500 dark:text-gray-400 line-clamp-2 max-w-md mt-1"
                  >
                    {{ item.description }}
                  </p>
                </div>
              </td>

              <!-- Price Column -->
              <td class="py-3.5 px-4 align-top text-right">
                <div class="font-black font-mono text-sm text-emerald-700 dark:text-emerald-400">
                  {{ formatMoney(item.price) }}
                </div>
                <div class="text-[10px] text-slate-400 mt-0.5">per item</div>
              </td>

              <!-- Stock Breakdown (Sizes for shirts, standard stock for lanyards) -->
              <td class="py-3.5 px-4 align-top">
                <!-- Shirt Sizes Breakdown -->
                <div v-if="item.item_type === 'shirt'" class="space-y-1.5">
                  <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                    <span>Sizes on hand:</span>
                    <button
                      type="button"
                      class="text-emerald-600 hover:text-emerald-700 hover:underline text-[10px] font-bold cursor-pointer border-0 bg-transparent"
                      @click="openAdjustModal(item)"
                    >
                      Quick Adjust
                    </button>
                  </div>
                  <div
                    v-if="item.sizes && Object.keys(item.sizes).length > 0"
                    class="flex flex-wrap gap-1"
                  >
                    <div
                      v-for="(qty, sz) in item.sizes"
                      :key="sz"
                      class="px-2 py-0.5 rounded-md text-[11px] font-mono border cursor-pointer hover:scale-105 transition-all flex items-center gap-1.5"
                      :class="
                        Number(qty) > 0
                          ? 'bg-slate-50 dark:bg-gray-800 border-slate-200 dark:border-gray-700 text-slate-800 dark:text-gray-200'
                          : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-500 dark:text-rose-400 opacity-60'
                      "
                      @click="openAdjustModal(item, sz)"
                      :title="`Click to adjust stock for size ${sz}`"
                    >
                      <span class="font-bold text-slate-600 dark:text-gray-300">{{ sz }}:</span>
                      <span
                        :class="
                          Number(qty) > 0
                            ? 'font-black text-emerald-700 dark:text-emerald-400'
                            : 'font-black text-rose-600'
                        "
                      >
                        {{ qty }}
                      </span>
                    </div>
                  </div>
                  <div v-else class="text-[11px] italic text-slate-400">
                    No size breakdown configured.
                  </div>
                </div>

                <!-- Standard Merchandise Stock (Lanyards, Keychains, Medals) -->
                <div v-else class="space-y-1.5">
                  <div class="flex items-center gap-2">
                    <span
                      class="px-2.5 py-1 rounded-full text-xs font-bold border"
                      :class="
                        item.stock_quantity > 10
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                          : item.stock_quantity > 0
                          ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                          : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                      "
                    >
                      <i
                        :class="[
                          'fa text-[10px] mr-1',
                          item.stock_quantity > 10
                            ? 'fa-circle-check text-emerald-600'
                            : item.stock_quantity > 0
                            ? 'fa-circle-exclamation text-amber-600'
                            : 'fa-circle-xmark text-rose-600',
                        ]"
                      ></i>
                      {{ item.stock_quantity }} PCS on hand
                    </span>
                    <button
                      type="button"
                      class="text-emerald-600 hover:text-emerald-700 text-xs font-bold hover:underline cursor-pointer border-0 bg-transparent"
                      @click="openAdjustModal(item)"
                    >
                      Adjust
                    </button>
                  </div>
                </div>
              </td>

              <!-- Total Stock Column -->
              <td class="py-3.5 px-4 align-top text-center">
                <div
                  class="font-black text-base font-mono"
                  :class="
                    item.total_stock > 0
                      ? 'text-slate-900 dark:text-white'
                      : 'text-rose-500'
                  "
                >
                  {{ item.total_stock || 0 }}
                </div>
                <div class="text-[10px] text-slate-400 font-medium">units total</div>
              </td>

              <!-- Actions Column -->
              <td class="py-3.5 px-4 align-top text-center">
                <div class="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    class="p-1.5 rounded-lg border text-xs cursor-pointer transition-colors"
                    :class="
                      darkMode
                        ? 'border-gray-700 text-gray-300 hover:bg-gray-700 hover:text-white'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                    "
                    @click="openEditModal(item)"
                    title="Edit Item Details"
                  >
                    <i class="fa fa-pen"></i>
                  </button>

                  <button
                    type="button"
                    class="p-1.5 rounded-lg border text-xs cursor-pointer transition-colors"
                    :class="
                      darkMode
                        ? 'border-emerald-800 text-emerald-400 hover:bg-emerald-900/60'
                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    "
                    @click="openAdjustModal(item)"
                    title="Adjust Stock Quantity"
                  >
                    <i class="fa fa-sliders"></i>
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    </template>

    <!-- PRE-ORDERS MANAGEMENT VIEW -->
    <template v-else>
      <!-- Pre-Order Status Summary Strip -->
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <button
          type="button"
          @click="preorderStatusFilter = 'pending'; fetchPreOrders()"
          class="p-3 rounded-xl border text-left transition cursor-pointer"
          :class="
            preorderStatusFilter === 'pending'
              ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/50'
              : darkMode
              ? 'bg-gray-800/90 border-gray-700'
              : 'bg-white border-slate-200 hover:border-sky-300'
          "
        >
          <div class="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400">Pending</div>
          <div class="text-lg font-black">{{ preorderSummary.pending_count || 0 }}</div>
        </button>

        <button
          type="button"
          @click="preorderStatusFilter = 'confirmed'; fetchPreOrders()"
          class="p-3 rounded-xl border text-left transition cursor-pointer"
          :class="
            preorderStatusFilter === 'confirmed'
              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50'
              : darkMode
              ? 'bg-gray-800/90 border-gray-700'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          "
        >
          <div class="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">Confirmed</div>
          <div class="text-lg font-black">{{ preorderSummary.confirmed_count || 0 }}</div>
        </button>

        <button
          type="button"
          @click="preorderStatusFilter = 'ready_for_pickup'; fetchPreOrders()"
          class="p-3 rounded-xl border text-left transition cursor-pointer"
          :class="
            preorderStatusFilter === 'ready_for_pickup'
              ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50'
              : darkMode
              ? 'bg-gray-800/90 border-gray-700'
              : 'bg-white border-slate-200 hover:border-amber-300'
          "
        >
          <div class="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">Ready for Pickup</div>
          <div class="text-lg font-black">{{ preorderSummary.ready_count || 0 }}</div>
        </button>

        <button
          type="button"
          @click="preorderStatusFilter = 'claimed'; fetchPreOrders()"
          class="p-3 rounded-xl border text-left transition cursor-pointer"
          :class="
            preorderStatusFilter === 'claimed'
              ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/50'
              : darkMode
              ? 'bg-gray-800/90 border-gray-700'
              : 'bg-white border-slate-200 hover:border-teal-300'
          "
        >
          <div class="text-[10px] font-bold uppercase text-teal-600 dark:text-teal-400">Claimed</div>
          <div class="text-lg font-black">{{ preorderSummary.claimed_count || 0 }}</div>
        </button>

        <button
          type="button"
          @click="preorderStatusFilter = 'cancelled'; fetchPreOrders()"
          class="p-3 rounded-xl border text-left transition cursor-pointer"
          :class="
            preorderStatusFilter === 'cancelled'
              ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50'
              : darkMode
              ? 'bg-gray-800/90 border-gray-700'
              : 'bg-white border-slate-200 hover:border-rose-300'
          "
        >
          <div class="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">Cancelled</div>
          <div class="text-lg font-black">{{ preorderSummary.cancelled_count || 0 }}</div>
        </button>
      </div>

      <div
        class="p-4 rounded-2xl border transition-all shadow-xs flex flex-col lg:flex-row gap-3.5 lg:items-center justify-between"
        :class="darkMode ? 'bg-gray-800/90 border-gray-700' : 'bg-white border-slate-200'"
      >
        <div class="relative flex-1 min-w-[240px]">
          <i class="fa fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
          <input
            v-model="preorderSearch"
            type="text"
            placeholder="Search by order code (ARPO-...), buyer name, email, or phone..."
            @keyup.enter="fetchPreOrders"
            class="w-full pl-9 pr-3.5 py-2 rounded-xl text-xs border outline-none transition-all"
            :class="darkMode ? 'bg-gray-900 border-gray-700 text-gray-100' : 'bg-slate-50 border-slate-200 text-slate-800'"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <label
            class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer select-none"
            :class="darkMode ? 'bg-gray-900 border-gray-700 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-800'"
            title="Automatically email both buyer and admin when status changes"
          >
            <input
              v-model="autoNotifyOnStatusChange"
              type="checkbox"
              class="accent-emerald-700 w-3.5 h-3.5 cursor-pointer"
            />
            <span>Auto-notify Buyer</span>
          </label>

          <select
            v-model="preorderStatusFilter"
            @change="fetchPreOrders"
            class="px-3 py-2 rounded-xl text-xs border outline-none cursor-pointer"
            :class="darkMode ? 'bg-gray-900 border-gray-700 text-gray-100' : 'bg-slate-50 border-slate-200 text-slate-800'"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Verification</option>
            <option value="confirmed">Confirmed</option>
            <option value="ready_for_pickup">Ready for Pickup</option>
            <option value="claimed">Claimed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <button
            type="button"
            @click="fetchPreOrders"
            class="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer border-0"
          >
            <i :class="['fa fa-rotate-right mr-1', preorderLoading && 'fa-spin']"></i>
            Filter / Refresh
          </button>
        </div>
      </div>

      <div
        v-if="preorderActionErrorMsg"
        class="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-3"
      >
        <div class="flex items-start gap-2">
          <i class="fa fa-triangle-exclamation text-rose-600 text-sm mt-0.5 shrink-0"></i>
          <span class="break-words">{{ preorderActionErrorMsg }}</span>
        </div>
        <button
          type="button"
          class="text-rose-600 hover:text-rose-800 cursor-pointer border-0 bg-transparent shrink-0"
          @click="preorderActionErrorMsg = ''"
        >
          <i class="fa fa-times"></i>
        </button>
      </div>

      <!-- BULK SELECTION ACTION BAR (Pre-Orders) -->
      <div
        v-if="selectedPreorderIds.length > 0"
        class="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 shadow-xs transition-all"
        :class="
          darkMode
            ? 'bg-rose-950/40 border-rose-800/80 text-rose-100'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        "
      >
        <div class="flex items-center gap-2.5 text-xs font-bold">
          <span class="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-black">
            {{ selectedPreorderIds.length }}
          </span>
          <span>
            pre-order{{ selectedPreorderIds.length === 1 ? "" : "s" }} selected
          </span>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors"
            :class="
              darkMode
                ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            "
            @click="clearPreorderSelection"
          >
            Clear Selection
          </button>
          <button
            type="button"
            :disabled="bulkDeletingPreorders"
            class="px-3.5 py-1.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white cursor-pointer border-0 flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            @click="confirmDeleteSelectedPreorders"
          >
            <i :class="['fa', bulkDeletingPreorders ? 'fa-spinner fa-spin' : 'fa-trash']"></i>
            <span>Delete Selected ({{ selectedPreorderIds.length }})</span>
          </button>
        </div>
      </div>

      <div
        class="rounded-2xl border overflow-hidden shadow-xs"
        :class="darkMode ? 'bg-gray-800/90 border-gray-700' : 'bg-white border-slate-200'"
      >
        <div v-if="preorderLoading" class="p-12 text-center text-xs text-slate-400">
          <i class="fa fa-spinner fa-spin text-2xl text-emerald-600 mb-2"></i>
          <div>Loading pre-orders...</div>
        </div>

        <div v-else-if="preorderErrorMsg" class="p-12 text-center text-xs text-rose-500 space-y-2">
          <i class="fa fa-triangle-exclamation text-2xl"></i>
          <div class="font-bold text-sm">{{ preorderErrorMsg }}</div>
          <button
            type="button"
            @click="fetchPreOrders"
            class="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer border-0"
          >
            Retry
          </button>
        </div>

        <div v-else-if="preorders.length === 0" class="p-12 text-center text-xs text-slate-400 space-y-2">
          <i class="fa fa-bag-shopping text-3xl text-slate-300"></i>
          <div class="font-bold text-sm text-slate-600 dark:text-gray-300">No pre-orders yet</div>
          <p>Pre-orders placed on animorun.lsu.edu.ph will appear here automatically.</p>
        </div>

        <div v-else class="overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                class="border-b text-[11px] uppercase tracking-wider font-extrabold"
                :class="darkMode ? 'bg-gray-900/70 border-gray-700 text-gray-300' : 'bg-slate-50 border-slate-200 text-slate-600'"
              >
                <th class="py-3 px-3 w-10 text-center">
                  <input
                    type="checkbox"
                    :checked="allPreordersSelected"
                    :indeterminate.prop="somePreordersSelected"
                    aria-label="Select all visible pre-orders"
                    class="w-4 h-4 rounded accent-emerald-700 cursor-pointer align-middle"
                    @change="toggleSelectAllPreorders($event.target.checked)"
                  />
                </th>
                <th class="py-3 px-4">Order Code</th>
                <th class="py-3 px-4">Customer</th>
                <th class="py-3 px-4">Items Ordered</th>
                <th class="py-3 px-4">Payment</th>
                <th class="py-3 px-4 text-right">Total</th>
                <th class="py-3 px-4">Status &amp; Notify</th>
                <th class="py-3 px-4 text-center">Receipt</th>
              </tr>
            </thead>
            <tbody class="divide-y" :class="darkMode ? 'divide-gray-700' : 'divide-slate-100'">
              <tr
                v-for="order in preorders"
                :key="order.id"
                class="hover:bg-slate-50/70 dark:hover:bg-gray-800/50 transition-colors"
                :class="
                  selectedPreorderIds.includes(order.id)
                    ? darkMode
                      ? 'bg-emerald-950/30'
                      : 'bg-emerald-50/60'
                    : ''
                "
              >
                <td class="py-3.5 px-3 text-center align-top">
                  <input
                    type="checkbox"
                    :checked="selectedPreorderIds.includes(order.id)"
                    :aria-label="`Select pre-order ${order.order_code}`"
                    class="w-4 h-4 rounded accent-emerald-700 cursor-pointer mt-1"
                    @change="togglePreorderSelection(order.id)"
                  />
                </td>
                <td class="py-3.5 px-4 align-top font-mono font-black text-emerald-700 dark:text-emerald-400">
                  <div>{{ order.order_code }}</div>
                  <div class="text-[10px] font-normal text-slate-400 mt-0.5">
                    {{ new Date(order.created_at).toLocaleString() }}
                  </div>
                </td>
                <td class="py-3.5 px-4 align-top">
                  <div class="font-bold">{{ order.customer_name }}</div>
                  <div class="text-[11px] text-slate-500 dark:text-gray-400">{{ order.customer_email }}</div>
                  <div class="text-[11px] text-slate-500 dark:text-gray-400">{{ order.customer_phone }} • {{ order.affiliation }}</div>
                  <div v-if="order.notes" class="text-[11px] italic text-amber-600 dark:text-amber-400 mt-1">
                    "{{ order.notes }}"
                  </div>
                </td>
                <td class="py-3.5 px-4 align-top space-y-1">
                  <div v-for="(it, idx) in order.items" :key="idx" class="flex items-center gap-1.5">
                    <span class="font-bold">{{ it.quantity }}×</span>
                    <span>{{ it.name }}</span>
                    <span
                      v-if="it.size"
                      class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-gray-700"
                    >
                      {{ it.size }}
                    </span>
                  </div>
                </td>
                <td class="py-3.5 px-4 align-top">
                  <div class="font-semibold">{{ order.payment_method }}</div>
                  <div v-if="order.payment_reference" class="text-[11px] font-mono text-slate-500">
                    Ref: {{ order.payment_reference }}
                  </div>
                  <a
                    v-if="order.payment_proof_url"
                    :href="order.payment_proof_url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:underline mt-0.5"
                  >
                    <i class="fa fa-receipt"></i> View Proof
                  </a>
                </td>
                <td class="py-3.5 px-4 align-top text-right font-black text-sm">
                  {{ formatMoney(order.total_amount) }}
                </td>
                <td class="py-3.5 px-4 align-top space-y-1.5">
                  <select
                    :value="order.status"
                    @change="updatePreOrderStatus(order, $event.target.value)"
                    class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border outline-none cursor-pointer"
                    :class="preorderStatusBadgeClass(order.status)"
                  >
                    <option value="pending">Pending Verification</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="ready_for_pickup">Ready for Pickup</option>
                    <option value="claimed">Claimed</option>
                    <option value="cancelled">Cancelled (Restore Stock)</option>
                  </select>
                  <div v-if="order.last_notified_at" class="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <i class="fa fa-envelope-circle-check"></i>
                    <span>Notified ({{ order.last_notified_status || order.status }}) • {{ new Date(order.last_notified_at).toLocaleString() }}</span>
                  </div>
                  <div v-if="order.last_notification_error" class="text-[10px] text-rose-500 flex items-start gap-1 max-w-[220px]">
                    <i class="fa fa-triangle-exclamation mt-0.5 shrink-0"></i>
                    <span class="break-words">{{ order.last_notification_error }}</span>
                  </div>
                </td>
                <td class="py-3.5 px-4 align-top text-center">
                  <div class="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      @click="openReceiptModal(order)"
                      class="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition"
                      :class="darkMode ? 'border-gray-700 text-gray-200 hover:bg-gray-700' : 'border-slate-200 text-slate-700 hover:bg-slate-50'"
                      title="View Receipt Layout & Details"
                    >
                      <i class="fa fa-file-invoice mr-1"></i> Receipt
                    </button>
                    <button
                      type="button"
                      :disabled="notifyingOrderId === order.id"
                      @click="sendPreOrderReceiptNotification(order, { notifyCustomer: true, notifyAdmin: true })"
                      class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer border-0 disabled:opacity-50"
                      title="Send receipt"
                    >
                      <i :class="['fa mr-1', notifyingOrderId === order.id ? 'fa-spinner fa-spin' : 'fa-paper-plane']"></i>
                      <span>Notify</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- MODAL: OFFICIAL RECEIPT PREVIEW & NOTIFICATION -->
      <div
        v-if="activeReceiptOrder"
        class="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        @click.self="activeReceiptOrder = null"
      >
        <div
          class="w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden my-6"
          :class="darkMode ? 'bg-gray-900 border-gray-700 text-gray-100' : 'bg-white border-slate-200 text-slate-800'"
        >
          <div class="px-5 py-4 bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 text-white flex items-center justify-between">
            <div>
              <div class="text-[10px] uppercase tracking-widest font-bold text-emerald-200">
                The Emerald Run • Official Pre-Order Receipt
              </div>
              <h3 class="text-base font-black font-mono mt-0.5">{{ activeReceiptOrder.order_code }}</h3>
            </div>
            <button
              type="button"
              @click="activeReceiptOrder = null"
              class="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer border-0"
            >
              <i class="fa fa-times"></i>
            </button>
          </div>

          <div class="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
            <!-- Status Banner -->
            <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border" :class="preorderStatusBadgeClass(activeReceiptOrder.status)">
              <div>
                <div class="text-[10px] uppercase font-bold opacity-80">Current Status</div>
                <div class="text-sm font-black">{{ activeReceiptOrder.status_display || activeReceiptOrder.status }}</div>
              </div>
              <select
                :value="activeReceiptOrder.status"
                @change="updatePreOrderStatus(activeReceiptOrder, $event.target.value)"
                class="px-2.5 py-1.5 rounded-lg text-xs font-bold border bg-white text-slate-800 border-slate-300 cursor-pointer"
              >
                <option value="pending">Pending Verification</option>
                <option value="confirmed">Confirmed</option>
                <option value="ready_for_pickup">Ready for Pickup</option>
                <option value="claimed">Claimed</option>
                <option value="cancelled">Cancelled (Restore Stock)</option>
              </select>
            </div>

            <!-- Itemized Receipt Table -->
            <div class="p-3.5 rounded-xl border" :class="darkMode ? 'bg-gray-800/70 border-gray-700' : 'bg-slate-50 border-slate-200'">
              <div class="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-2">
                Itemized Receipt
              </div>
              <table class="w-full text-xs border-collapse">
                <thead>
                  <tr class="border-b text-[10px] uppercase text-slate-500" :class="darkMode ? 'border-gray-700' : 'border-slate-200'">
                    <th class="py-1.5 text-left">Item</th>
                    <th class="py-1.5 text-center">Qty</th>
                    <th class="py-1.5 text-right">Price</th>
                    <th class="py-1.5 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody class="divide-y" :class="darkMode ? 'divide-gray-700' : 'divide-slate-200'">
                  <tr v-for="(it, idx) in activeReceiptOrder.items" :key="idx">
                    <td class="py-2">
                      <span class="font-bold">{{ it.name }}</span>
                      <span v-if="it.size" class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        {{ it.size }}
                      </span>
                    </td>
                    <td class="py-2 text-center font-bold">{{ it.quantity }}</td>
                    <td class="py-2 text-right">{{ formatMoney(it.unit_price) }}</td>
                    <td class="py-2 text-right font-bold">{{ formatMoney(it.subtotal) }}</td>
                  </tr>
                </tbody>
              </table>
              <div class="flex items-center justify-between pt-3 mt-2 border-t text-sm font-black text-emerald-700 dark:text-emerald-400" :class="darkMode ? 'border-gray-700' : 'border-slate-300'">
                <span>Total ({{ activeReceiptOrder.total_items }} item{{ activeReceiptOrder.total_items === 1 ? '' : 's' }})</span>
                <span>{{ formatMoney(activeReceiptOrder.total_amount) }}</span>
              </div>
            </div>

            <!-- Buyer & Payment Details -->
            <div class="p-3.5 rounded-xl border space-y-1.5" :class="darkMode ? 'bg-gray-800/70 border-gray-700' : 'bg-slate-50 border-slate-200'">
              <div class="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1">
                Buyer &amp; Notification Details
              </div>
              <div class="flex justify-between gap-2"><span class="text-slate-500">Buyer:</span><span class="font-bold text-right">{{ activeReceiptOrder.customer_name }}</span></div>
              <div class="flex justify-between gap-2"><span class="text-slate-500">Email (TO):</span><span class="font-bold text-right">{{ activeReceiptOrder.customer_email }}</span></div>

              <div class="flex justify-between gap-2"><span class="text-slate-500">
                Admin</span></div>
              <div class="flex justify-between gap-2"><span class="text-slate-500">Mobile:</span><span class="font-bold text-right">{{ activeReceiptOrder.customer_phone }}</span></div>
              <div class="flex justify-between gap-2"><span class="text-slate-500">Pickup:</span><span class="font-bold text-right">{{ activeReceiptOrder.claiming_preference }}</span></div>
              <div class="flex justify-between gap-2"><span class="text-slate-500">Payment:</span><span class="font-bold text-right">{{ activeReceiptOrder.payment_method }}</span></div>
              <div v-if="activeReceiptOrder.payment_reference" class="flex justify-between gap-2"><span class="text-slate-500">Ref #:</span><span class="font-mono font-bold text-right">{{ activeReceiptOrder.payment_reference }}</span></div>
            </div>

            <div
              v-if="activeReceiptOrder.last_notification_error"
              class="p-3 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/50 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2"
            >
              <i class="fa fa-triangle-exclamation mt-0.5 shrink-0"></i>
              <span class="break-words">{{ activeReceiptOrder.last_notification_error }}</span>
            </div>

            <!-- Notification Dispatch Buttons -->
            <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <button
                type="button"
                :disabled="notifyingOrderId === activeReceiptOrder.id"
                @click="sendPreOrderReceiptNotification(activeReceiptOrder, { notifyCustomer: true, notifyAdmin: true })"
                class="flex-1 py-2.5 px-4 rounded-xl text-xs font-black bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer border-0 flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <i :class="['fa', notifyingOrderId === activeReceiptOrder.id ? 'fa-spinner fa-spin' : 'fa-paper-plane']"></i>
                <span>Send Receipt</span>
              </button>

              <button
                type="button"
                :disabled="notifyingOrderId === activeReceiptOrder.id"
                @click="sendPreOrderReceiptNotification(activeReceiptOrder, { notifyCustomer: false, notifyAdmin: true })"
                class="py-2.5 px-3.5 rounded-xl text-xs font-bold border cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                :class="darkMode ? 'border-gray-700 text-gray-200 hover:bg-gray-800' : 'border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100'"
              >
                <i class="fa fa-shield-halved"></i>
                <span>Admin Copy Only</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- ============================================================== -->
    <!-- MODAL: ADD / EDIT MERCHANDISE ITEM                             -->
    <!-- ============================================================== -->
    <div
      v-if="showModal"
      class="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      @click.self="closeModal"
    >
      <div
        class="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden my-6 transition-all"
        :class="
          darkMode
            ? 'bg-gray-900 border-gray-700 text-gray-100'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <!-- Modal Header -->
        <div class="px-5 py-4 bg-emerald-800 text-white flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <i class="fa fa-box-archive text-lg"></i>
            <div>
              <h2 class="text-base font-black">
                {{ isEditing ? "Edit Merchandise Item" : "Add New Merchandise Item" }}
              </h2>
              <p class="text-[11px] text-emerald-200">
                Configure photos, prices, category, and size stock counts.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="text-white hover:text-emerald-200 text-sm p-1.5 rounded-lg cursor-pointer border-0 bg-transparent"
            @click="closeModal"
          >
            <i class="fa fa-times"></i>
          </button>
        </div>

        <!-- Modal Body Form -->
        <div class="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
          <!-- Item Name -->
          <div>
            <label class="block font-bold mb-1">
              Merchandise Name <span class="text-rose-500">*</span>
            </label>
            <input
              v-model="formData.name"
              type="text"
              placeholder="e.g. Event Shirt (3KM), Lanyard with Key Chain (10KM)"
              class="w-full px-3 py-2 rounded-xl border outline-none text-xs"
              :class="
                darkMode
                  ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white focus:border-emerald-600'
              "
            />
          </div>

          <!-- Category, Distance & Item Type Grid -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block font-bold mb-1">Category</label>
              <select
                v-model="formData.category"
                class="w-full px-3 py-2 rounded-xl border outline-none text-xs"
                :class="
                  darkMode
                    ? 'bg-gray-800 border-gray-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                "
              >
                <option value="Event Shirt">Event Shirt</option>
                <option value="Finisher Shirt">Finisher Shirt</option>
                <option value="Lanyards">Lanyards</option>
                <option value="Key Chain">Key Chain</option>
                <option value="Lanyard with Key Chain">Lanyard with Key Chain</option>
                <option value="Pet Bandana">Pet Bandana</option>
                <option value="Finisher Medals">Finisher Medals</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label class="block font-bold mb-1">Race Distance</label>
              <select
                v-model="formData.race_category"
                class="w-full px-3 py-2 rounded-xl border outline-none text-xs"
                :class="
                  darkMode
                    ? 'bg-gray-800 border-gray-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                "
              >
                <option value="">None / General</option>
                <option value="1KM">1KM (Pet Run)</option>
                <option value="3KM">3KM</option>
                <option value="10KM">10KM</option>
                <option value="20KM">20KM</option>
                <option value="All">All Categories</option>
              </select>
            </div>

            <div>
              <label class="block font-bold mb-1">Item Type</label>
              <select
                v-model="formData.item_type"
                class="w-full px-3 py-2 rounded-xl border outline-none text-xs font-bold"
                :class="
                  darkMode
                    ? 'bg-gray-800 border-gray-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                "
              >
                <option value="shirt">T-Shirt (Size Matrix)</option>
                <option value="standard">Standard (Single Stock)</option>
              </select>
            </div>
          </div>

          <!-- Selling Price -->
          <div>
            <label class="block font-bold mb-1">
              Selling Price (₱ PHP) <span class="text-rose-500">*</span>
            </label>
            <div class="relative">
              <span class="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400">₱</span>
              <input
                v-model.number="formData.price"
                type="number"
                step="0.01"
                min="0"
                placeholder="400.00"
                class="w-full pl-8 pr-3 py-2 rounded-xl border outline-none text-xs font-mono font-bold"
                :class="
                  darkMode
                    ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                    : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white focus:border-emerald-600'
                "
              />
            </div>
          </div>

          <!-- ============================================== -->
          <!-- IMAGE ARRAY MANAGER: 1st Image is Main Photo   -->
          <!-- ============================================== -->
          <div class="p-4 rounded-xl border space-y-3 bg-slate-50/70 dark:bg-gray-800/60 border-slate-200 dark:border-gray-700">
            <div class="flex items-center justify-between">
              <div>
                <label class="font-black text-xs flex items-center gap-1.5 text-slate-900 dark:text-white">
                  <i class="fa fa-images text-emerald-600"></i>
                  <span>Product Images (Array)</span>
                </label>
                <p class="text-[10px] text-slate-400">
                  <strong class="text-emerald-700 dark:text-emerald-400">1st image</strong> is the primary display image; others show different product angles.
                </p>
              </div>
              <label
                class="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer transition-colors flex items-center gap-1"
              >
                <i v-if="uploadingImage" class="fa fa-spinner fa-spin"></i>
                <i v-else class="fa fa-upload"></i>
                <span>Upload Photos</span>
                <input
                  ref="fileInputRef"
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                  class="hidden"
                  @change="handleFileUpload"
                  :disabled="uploadingImage"
                />
              </label>
            </div>

            <!-- Add by URL input -->
            <div class="flex gap-2">
              <input
                v-model="newImageUrl"
                type="url"
                placeholder="Or paste a .png, .jpg, or .jpeg image URL (https://...)"
                class="flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none"
                :class="
                  darkMode
                    ? 'bg-gray-900 border-gray-700 text-white'
                    : 'bg-white border-slate-200 text-slate-800'
                "
                @keydown.enter.prevent="addImageUrl"
              />
              <button
                type="button"
                class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-gray-700 text-slate-800 dark:text-gray-200 text-xs font-bold hover:bg-slate-300 transition-colors cursor-pointer border-0"
                @click="addImageUrl"
              >
                Add URL
              </button>
            </div>

            <!-- Images Preview Grid -->
            <div
              v-if="formData.images && formData.images.length > 0"
              class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1"
            >
              <div
                v-for="(img, idx) in formData.images"
                :key="idx"
                class="relative rounded-xl border overflow-hidden group/thumb bg-black/10 aspect-square"
                :class="
                  idx === 0
                    ? 'border-emerald-600 ring-2 ring-emerald-500'
                    : 'border-slate-300 dark:border-gray-600'
                "
              >
                <img :src="cleanURL(img)" class="w-full h-full object-cover" />

                <!-- Badge: Main or Angle -->
                <span
                  class="absolute top-1 left-1 text-[9px] font-black px-1.5 py-0.5 rounded-md"
                  :class="
                    idx === 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-black/70 text-white'
                  "
                >
                  {{ idx === 0 ? "★ MAIN" : `Angle #${idx + 1}` }}
                </span>

                <!-- Action overlay on hover -->
                <div class="absolute inset-0 bg-black/60 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                  <button
                    v-if="idx !== 0"
                    type="button"
                    class="p-1.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold cursor-pointer border-0 hover:bg-emerald-700"
                    title="Set as Main Photo"
                    @click="setAsMainImage(idx)"
                  >
                    ★ Main
                  </button>
                  <button
                    type="button"
                    class="p-1.5 rounded-md bg-rose-600 text-white text-[10px] cursor-pointer border-0 hover:bg-rose-700"
                    title="Remove Photo"
                    @click="removeImage(idx)"
                  >
                    <i class="fa fa-trash"></i>
                  </button>
                </div>
              </div>
            </div>
            <div v-else class="text-center py-3 text-[11px] text-slate-400">
              No images uploaded yet. You can upload multiple angle shots or paste image links.
            </div>
          </div>

          <!-- ============================================== -->
          <!-- STOCK SECTION: SHIRT SIZES vs STANDARD STOCKS -->
          <!-- ============================================== -->
          <!-- Case A: T-Shirt Size Matrix -->
          <div
            v-if="formData.item_type === 'shirt'"
            class="p-4 rounded-xl border space-y-3 bg-blue-50/40 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900"
          >
            <div class="flex items-center justify-between">
              <div>
                <label class="font-black text-xs text-blue-950 dark:text-blue-300 flex items-center gap-1.5">
                  <i class="fa fa-shirt"></i>
                  <span>Shirt Sizes &amp; Available Quantities</span>
                </label>
                <p class="text-[10px] text-slate-400">
                  Enter quantity remaining for each size turned over to the bookstore.
                </p>
              </div>
              <div class="text-right">
                <span class="text-[10px] text-slate-400">Total Calculated:</span>
                <span class="font-mono font-black text-sm text-emerald-700 dark:text-emerald-400 ml-1">
                  {{ modalCalculatedTotalStock }} pcs
                </span>
              </div>
            </div>

            <!-- Size Inputs Grid -->
            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div
                v-for="(qty, sz) in formData.sizes"
                :key="sz"
                class="p-2 rounded-lg border bg-white dark:bg-gray-800 border-slate-200 dark:border-gray-700 space-y-1 relative group/sz"
              >
                <div class="flex items-center justify-between">
                  <span class="font-bold text-[11px] text-slate-700 dark:text-gray-300">{{ sz }}</span>
                  <button
                    type="button"
                    class="text-slate-300 hover:text-rose-500 text-[10px] border-0 bg-transparent cursor-pointer"
                    title="Remove this size"
                    @click="removeSize(sz)"
                  >
                    <i class="fa fa-times"></i>
                  </button>
                </div>
                <input
                  v-model.number="formData.sizes[sz]"
                  type="number"
                  min="0"
                  class="w-full px-2 py-1 rounded border text-xs font-mono font-bold text-center outline-none"
                  :class="
                    darkMode
                      ? 'bg-gray-900 border-gray-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  "
                />
              </div>
            </div>

            <!-- Add custom size option -->
            <div class="flex items-center gap-2 pt-1">
              <input
                v-model="newCustomSizeName"
                type="text"
                placeholder="Add custom size (e.g. 5XL, Kids 4-5)..."
                class="px-2.5 py-1.5 rounded-lg border text-xs outline-none flex-1 max-w-xs"
                :class="
                  darkMode
                    ? 'bg-gray-900 border-gray-700 text-white'
                    : 'bg-white border-slate-200 text-slate-800'
                "
                @keydown.enter.prevent="addCustomSize"
              />
              <button
                type="button"
                class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer border-0"
                @click="addCustomSize"
              >
                + Add Size
              </button>
            </div>
          </div>

          <!-- Case B: Standard Merchandise Stocks (Lanyards, Keychains, Medals) -->
          <div
            v-else
            class="p-4 rounded-xl border space-y-2 bg-emerald-50/40 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900"
          >
            <label class="block font-black text-xs text-emerald-950 dark:text-emerald-300 flex items-center gap-1.5">
              <i class="fa fa-layer-group"></i>
              <span>Stock Quantity (Single count for Lanyards/Keychains)</span>
            </label>
            <p class="text-[10px] text-slate-400">
              Total number of physical units in inventory.
            </p>
            <input
              v-model.number="formData.stock_quantity"
              type="number"
              min="0"
              class="w-full px-3 py-2 rounded-xl border text-sm font-mono font-black outline-none"
              :class="
                darkMode
                  ? 'bg-gray-800 border-gray-700 text-white'
                  : 'bg-white border-slate-200 text-slate-800'
              "
            />
          </div>

          <!-- Description / Notes -->
          <div>
            <label class="block font-bold mb-1">Description / Turnover Notes</label>
            <textarea
              v-model="formData.description"
              rows="2"
              placeholder="Add details, official inventory counts, handover notes..."
              class="w-full px-3 py-2 rounded-xl border outline-none text-xs resize-none"
              :class="
                darkMode
                  ? 'bg-gray-800 border-gray-700 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              "
            ></textarea>
          </div>
        </div>

        <!-- Modal Footer -->
        <div
          class="px-5 py-3.5 border-t flex items-center justify-end gap-2"
          :class="darkMode ? 'border-gray-800' : 'border-slate-100'"
        >
          <button
            type="button"
            class="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            :class="
              darkMode
                ? 'border-gray-700 text-gray-300 hover:bg-gray-800'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100'
            "
            @click="closeModal"
          >
            Cancel
          </button>
          <button
            type="button"
            class="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all shadow-md cursor-pointer border-0 flex items-center gap-1.5"
            :disabled="saving"
            @click="saveItem"
          >
            <i v-if="saving" class="fa fa-spinner fa-spin"></i>
            <span>{{ isEditing ? "Save Changes" : "Create Item" }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- MODAL: QUICK STOCK ADJUST (For Rapid Sales / Restock Updates)   -->
    <!-- ============================================================== -->
    <div
      v-if="showAdjustModal && adjustItem"
      class="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      @click.self="showAdjustModal = false"
    >
      <div
        class="w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden"
        :class="
          darkMode
            ? 'bg-gray-900 border-gray-700 text-gray-100'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div class="px-5 py-3.5 bg-emerald-800 text-white flex items-center justify-between">
          <div class="flex items-center gap-2">
            <i class="fa fa-sliders text-sm"></i>
            <span class="font-black text-sm">Quick Stock Adjust</span>
          </div>
          <button
            type="button"
            class="text-white hover:text-emerald-200 cursor-pointer border-0 bg-transparent"
            @click="showAdjustModal = false"
          >
            <i class="fa fa-times"></i>
          </button>
        </div>

        <div class="p-5 space-y-3.5 text-xs">
          <div class="font-bold text-sm text-emerald-800 dark:text-emerald-400">
            {{ adjustItem.name }}
          </div>

          <!-- Shirt Size selection if apparel -->
          <div v-if="adjustItem.item_type === 'shirt'" class="space-y-1">
            <label class="block font-bold">Select Size to Adjust:</label>
            <select
              v-model="adjustSize"
              class="w-full px-3 py-2 rounded-xl border outline-none font-bold text-xs"
              :class="
                darkMode
                  ? 'bg-gray-800 border-gray-700 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              "
              @change="onAdjustSizeChange"
            >
              <option
                v-for="(qty, sz) in adjustItem.sizes"
                :key="sz"
                :value="sz"
              >
                Size {{ sz }} (Current: {{ qty }} pcs)
              </option>
            </select>
          </div>

          <!-- New Quantity Override -->
          <div class="space-y-1">
            <label class="block font-bold">New Exact Quantity on Hand:</label>
            <input
              v-model.number="adjustNewQty"
              type="number"
              min="0"
              class="w-full px-3 py-2 rounded-xl border text-base font-mono font-black outline-none text-center"
              :class="
                darkMode
                  ? 'bg-gray-800 border-gray-700 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              "
            />
          </div>

          <!-- Quick Delta Steppers -->
          <div class="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg border text-xs font-bold hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
              @click="adjustNewQty = Math.max(0, (adjustNewQty || 0) - 10)"
            >
              -10
            </button>
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg border text-xs font-bold hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
              @click="adjustNewQty = Math.max(0, (adjustNewQty || 0) - 1)"
            >
              -1
            </button>
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg border text-xs font-bold hover:bg-emerald-50 hover:text-emerald-600 transition-colors cursor-pointer"
              @click="adjustNewQty = (adjustNewQty || 0) + 1"
            >
              +1
            </button>
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg border text-xs font-bold hover:bg-emerald-50 hover:text-emerald-600 transition-colors cursor-pointer"
              @click="adjustNewQty = (adjustNewQty || 0) + 10"
            >
              +10
            </button>
          </div>
        </div>

        <div class="px-5 py-3 border-t flex justify-end gap-2" :class="darkMode ? 'border-gray-800' : 'border-slate-100'">
          <button
            type="button"
            class="px-3.5 py-1.5 rounded-xl border text-xs cursor-pointer"
            @click="showAdjustModal = false"
          >
            Cancel
          </button>
          <button
            type="button"
            class="px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer border-0"
            :disabled="adjusting"
            @click="applyStockAdjust"
          >
            <i v-if="adjusting" class="fa fa-spinner fa-spin mr-1"></i>
            Apply Stock
          </button>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- MODAL: IMAGE GALLERY / LIGHTBOX                                -->
    <!-- ============================================================== -->
    <div
      v-if="galleryModal && activeGalleryItem"
      class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4"
      @click.self="closeGallery"
    >
      <div class="w-full max-w-3xl flex flex-col items-center space-y-3">
        <!-- Gallery Top Bar -->
        <div class="w-full flex items-center justify-between text-white px-2">
          <div>
            <h3 class="font-black text-base">{{ activeGalleryItem.name }}</h3>
            <span class="text-xs text-emerald-400 font-mono">
              {{ activeImageIndex === 0 ? "★ Main Image" : `Angle Photo #${activeImageIndex + 1}` }}
              ({{ activeImageIndex + 1 }} of {{ activeGalleryItem.images.length }})
            </span>
          </div>
          <button
            type="button"
            class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white border-0 cursor-pointer flex items-center justify-center text-sm"
            @click="closeGallery"
          >
            <i class="fa fa-times"></i>
          </button>
        </div>

        <!-- Main Display Photo -->
        <div class="relative w-full max-h-[65vh] flex items-center justify-center bg-black/40 rounded-2xl overflow-hidden p-2">
          <img
            :src="activeGalleryItem.images[activeImageIndex]"
            class="max-w-full max-h-[60vh] object-contain rounded-xl shadow-2xl"
          />

          <!-- Nav Prev / Next buttons -->
          <button
            v-if="activeGalleryItem.images.length > 1"
            type="button"
            class="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 text-white hover:bg-black/90 cursor-pointer border-0 flex items-center justify-center text-sm transition-all"
            @click="
              activeImageIndex =
                (activeImageIndex - 1 + activeGalleryItem.images.length) %
                activeGalleryItem.images.length
            "
          >
            <i class="fa fa-chevron-left"></i>
          </button>

          <button
            v-if="activeGalleryItem.images.length > 1"
            type="button"
            class="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 text-white hover:bg-black/90 cursor-pointer border-0 flex items-center justify-center text-sm transition-all"
            @click="
              activeImageIndex =
                (activeImageIndex + 1) % activeGalleryItem.images.length
            "
          >
            <i class="fa fa-chevron-right"></i>
          </button>
        </div>

        <!-- Thumbnails Strip -->
        <div
          v-if="activeGalleryItem.images.length > 1"
          class="flex items-center gap-2 overflow-x-auto p-1.5 bg-black/40 rounded-xl max-w-full"
        >
          <div
            v-for="(img, idx) in activeGalleryItem.images"
            :key="idx"
            class="w-14 h-14 rounded-lg overflow-hidden border-2 cursor-pointer shrink-0 transition-transform hover:scale-105"
            :class="
              activeImageIndex === idx
                ? 'border-emerald-400 ring-2 ring-emerald-500 scale-105'
                : 'border-white/30 opacity-60 hover:opacity-100'
            "
            @click="activeImageIndex = idx"
          >
            <img :src="img" class="w-full h-full object-cover" />
          </div>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- v-if CONFIRMATION MODAL (Replaces browser confirm())           -->
    <!-- ============================================================== -->
    <div
      v-if="confirmModal.visible"
      class="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      @click.self="closeConfirmModal"
    >
      <div
        class="w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden transition-all"
        :class="
          darkMode
            ? 'bg-gray-900 border-gray-700 text-gray-100'
            : 'bg-white border-slate-200 text-slate-800'
        "
      >
        <div
          class="px-5 py-4 text-white flex items-center justify-between"
          :class="
            confirmModal.tone === 'danger'
              ? 'bg-rose-700'
              : confirmModal.tone === 'amber'
              ? 'bg-amber-600'
              : 'bg-emerald-800'
          "
        >
          <div class="flex items-center gap-2.5">
            <i
              :class="[
                'fa text-base',
                confirmModal.tone === 'danger'
                  ? 'fa-trash-can'
                  : confirmModal.tone === 'amber'
                  ? 'fa-database'
                  : 'fa-circle-check',
              ]"
            ></i>
            <h3 class="text-sm font-black">{{ confirmModal.title }}</h3>
          </div>
          <button
            type="button"
            class="text-white/80 hover:text-white cursor-pointer border-0 bg-transparent text-sm"
            :disabled="confirmModal.loading"
            @click="closeConfirmModal"
          >
            <i class="fa fa-times"></i>
          </button>
        </div>

        <div class="p-5 text-xs leading-relaxed" :class="darkMode ? 'text-gray-300' : 'text-slate-600'">
          {{ confirmModal.message }}
        </div>

        <div
          class="px-5 py-3.5 border-t flex items-center justify-end gap-2"
          :class="darkMode ? 'border-gray-800' : 'border-slate-100'"
        >
          <button
            type="button"
            class="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            :class="
              darkMode
                ? 'border-gray-700 text-gray-300 hover:bg-gray-800'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100'
            "
            :disabled="confirmModal.loading"
            @click="closeConfirmModal"
          >
            Cancel
          </button>
          <button
            type="button"
            class="px-4 py-2 rounded-xl text-white text-xs font-black cursor-pointer border-0 flex items-center gap-1.5 shadow-sm disabled:opacity-60"
            :class="
              confirmModal.tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700'
                : confirmModal.tone === 'amber'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-emerald-700 hover:bg-emerald-800'
            "
            :disabled="confirmModal.loading"
            @click="executeConfirmModal"
          >
            <i v-if="confirmModal.loading" class="fa fa-spinner fa-spin"></i>
            <span>{{ confirmModal.confirmLabel }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- ============================================================== -->
    <!-- FLOATING TOASTER NOTIFICATION (Replaces browser alert())       -->
    <!-- ============================================================== -->
    <div
      v-if="toaster.visible"
      role="status"
      aria-live="polite"
      class="fixed top-5 right-5 z-[100] w-[calc(100%-2.5rem)] max-w-sm rounded-2xl border shadow-2xl p-4 flex items-start gap-3 transition-all"
      :class="
        toaster.type === 'error'
          ? darkMode
            ? 'bg-gray-900 border-rose-700 text-rose-200'
            : 'bg-white border-rose-300 text-slate-800'
          : toaster.type === 'warning'
          ? darkMode
            ? 'bg-gray-900 border-amber-700 text-amber-200'
            : 'bg-white border-amber-300 text-slate-800'
          : darkMode
          ? 'bg-gray-900 border-emerald-700 text-emerald-200'
          : 'bg-white border-emerald-300 text-slate-800'
      "
    >
      <div
        class="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-sm"
        :class="
          toaster.type === 'error'
            ? 'bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400'
            : toaster.type === 'warning'
            ? 'bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-400'
            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
        "
      >
        <i
          :class="[
            'fa',
            toaster.type === 'error'
              ? 'fa-circle-xmark'
              : toaster.type === 'warning'
              ? 'fa-triangle-exclamation'
              : 'fa-circle-check',
          ]"
        ></i>
      </div>
      <div class="flex-1 min-w-0 text-xs">
        <div class="font-black text-slate-900 dark:text-white">
          {{ toaster.title }}
        </div>
        <p class="mt-0.5 text-slate-600 dark:text-gray-300 break-words leading-snug">
          {{ toaster.message }}
        </p>
      </div>
      <button
        type="button"
        class="text-slate-400 hover:text-slate-600 dark:hover:text-gray-200 cursor-pointer border-0 bg-transparent p-1 shrink-0"
        @click="closeToaster"
        aria-label="Close notification"
      >
        <i class="fa fa-times text-xs"></i>
      </button>
    </div>
  </div>
</template>
