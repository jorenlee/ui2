<script setup>
import { ref, computed, onMounted } from 'vue';

defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['change-view']);

const config = useRuntimeConfig();
const endpoint = config.public.apiUrl;

const requests = ref([]);
const loading = ref(false);
const errorMsg = ref('');
const searchQuery = ref('');
const statusFilter = ref('All');

const selectedRequest = ref(null);
const editStatus = ref('Pending');
const editNotes = ref('');
const saving = ref(false);
const deletingId = ref(null);

const statusOptions = [
  'All',
  'Pending',
  'Approved',
  'Released',
  'Returned',
  'Completed',
  'Cancelled',
];

const editableStatusOptions = statusOptions.filter((s) => s !== 'All');

const fetchRequests = async () => {
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await $fetch(`${endpoint}/api/etc/requests/list/`);
    requests.value = Array.isArray(res) ? res : (res?.results || []);
  } catch (err) {
    errorMsg.value = 'Failed to load ETC service requests. Please try again.';
    console.error('ETC dashboard fetch error:', err);
  } finally {
    loading.value = false;
  }
};

onMounted(fetchRequests);

const filteredRequests = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return requests.value.filter((item) => {
    if (statusFilter.value !== 'All' && item.status !== statusFilter.value) {
      return false;
    }
    if (!q) return true;
    const organizerText = item.organizer === 'Other' ? (item.organizer_custom || 'Other') : (item.organizer || '');
    return [
      item.tracking_id,
      item.name,
      item.id_number,
      item.email,
      item.contact_number,
      organizerText,
      item.service,
      item.location,
    ]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });
});

const stats = computed(() => {
  const all = requests.value;
  return {
    total: all.length,
    pending: all.filter((r) => r.status === 'Pending').length,
    active: all.filter((r) => r.status === 'Approved' || r.status === 'Released').length,
    completed: all.filter((r) => r.status === 'Completed' || r.status === 'Returned').length,
  };
});

const statusBadgeClass = (status) => {
  switch (status) {
    case 'Pending':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Approved':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'Released':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    case 'Returned':
      return 'bg-teal-100 text-teal-800 border-teal-200';
    case 'Completed':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Cancelled':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const openDetails = (req) => {
  selectedRequest.value = req;
  editStatus.value = req.status || 'Pending';
  editNotes.value = req.admin_notes || '';
};

const closeDetails = () => {
  selectedRequest.value = null;
};

const saveRequestUpdate = async () => {
  if (!selectedRequest.value) return;
  saving.value = true;
  try {
    const updated = await $fetch(`${endpoint}/api/etc/requests/${selectedRequest.value.id}/`, {
      method: 'PATCH',
      body: {
        status: editStatus.value,
        admin_notes: editNotes.value,
      },
    });
    const idx = requests.value.findIndex((r) => r.id === selectedRequest.value.id);
    if (idx !== -1) {
      requests.value[idx] = { ...requests.value[idx], ...updated };
    }
    selectedRequest.value = { ...selectedRequest.value, ...updated };
    closeDetails();
  } catch (err) {
    console.error('Failed to update ETC request:', err);
    errorMsg.value = 'Could not update request status. Please try again.';
  } finally {
    saving.value = false;
  }
};

const deleteRequest = async (req) => {
  if (!confirm(`Delete request ${req.tracking_id} from ${req.name}?`)) return;
  deletingId.value = req.id;
  try {
    await $fetch(`${endpoint}/api/etc/requests/${req.id}/`, {
      method: 'DELETE',
    });
    requests.value = requests.value.filter((r) => r.id !== req.id);
    if (selectedRequest.value?.id === req.id) {
      closeDetails();
    }
  } catch (err) {
    console.error('Failed to delete ETC request:', err);
    errorMsg.value = 'Could not delete request. Please try again.';
  } finally {
    deletingId.value = null;
  }
};
</script>

<template>
  <div class="p-4 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <button
          type="button"
          class="text-xs font-bold text-emerald-700 hover:underline mb-1 inline-flex items-center gap-1.5 cursor-pointer bg-transparent border-0 p-0"
          @click="emit('change-view', 'Menu')"
        >
          <i class="fa fa-arrow-left"></i>
          Back to Menu
        </button>
        <h1 :class="['text-xl sm:text-2xl font-black tracking-tight', darkMode ? 'text-white' : 'text-slate-900']">
          ETC Request Form List
        </h1>
        <p :class="['text-xs mt-0.5', darkMode ? 'text-gray-400' : 'text-slate-500']">
          Educational Technology Center · myZ1 Service Requests
        </p>
      </div>

      <div class="flex items-center gap-2">
        <a
          href="/etc"
          target="_blank"
          rel="noopener noreferrer"
          class="px-3.5 py-2 rounded-xl text-xs font-bold border border-emerald-700/25 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-colors inline-flex items-center gap-1.5"
        >
          <i class="fa fa-external-link"></i>
          Open Public Form
        </a>
        <button
          type="button"
          class="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#14532d] hover:bg-[#166534] text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer border-0 shadow-sm"
          :disabled="loading"
          @click="fetchRequests"
        >
          <i :class="['fa fa-rotate-right', loading && 'fa-spin']"></i>
          Refresh
        </button>
      </div>
    </div>

    <!-- Stats Cards -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div :class="['rounded-2xl border p-4', darkMode ? 'bg-gray-900/60 border-gray-700' : 'bg-white border-slate-200 shadow-xs']">
        <div :class="['text-[11px] font-bold uppercase tracking-wider', darkMode ? 'text-gray-400' : 'text-slate-500']">Total Requests</div>
        <div :class="['text-2xl font-black mt-1', darkMode ? 'text-white' : 'text-slate-900']">{{ stats.total }}</div>
      </div>
      <div :class="['rounded-2xl border p-4', darkMode ? 'bg-gray-900/60 border-gray-700' : 'bg-white border-slate-200 shadow-xs']">
        <div class="text-[11px] font-bold uppercase tracking-wider text-amber-600">Pending Review</div>
        <div class="text-2xl font-black mt-1 text-amber-600">{{ stats.pending }}</div>
      </div>
      <div :class="['rounded-2xl border p-4', darkMode ? 'bg-gray-900/60 border-gray-700' : 'bg-white border-slate-200 shadow-xs']">
        <div class="text-[11px] font-bold uppercase tracking-wider text-sky-600">Approved / Released</div>
        <div class="text-2xl font-black mt-1 text-sky-600">{{ stats.active }}</div>
      </div>
      <div :class="['rounded-2xl border p-4', darkMode ? 'bg-gray-900/60 border-gray-700' : 'bg-white border-slate-200 shadow-xs']">
        <div class="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Completed / Returned</div>
        <div class="text-2xl font-black mt-1 text-emerald-600">{{ stats.completed }}</div>
      </div>
    </div>

    <!-- Error Alert -->
    <div v-if="errorMsg" class="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 text-xs font-semibold flex items-center justify-between">
      <span><i class="fa fa-circle-exclamation mr-1.5"></i>{{ errorMsg }}</span>
      <button type="button" class="text-rose-500 hover:text-rose-700 bg-transparent border-0 cursor-pointer" @click="errorMsg = ''">
        <i class="fa fa-times"></i>
      </button>
    </div>

    <!-- Search & Filters -->
    <div :class="['rounded-2xl border p-3.5 flex flex-col sm:flex-row gap-3', darkMode ? 'bg-gray-900/60 border-gray-700' : 'bg-white border-slate-200 shadow-xs']">
      <div class="relative flex-1">
        <i class="fa fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search tracking ID, name, ID number, organizer, service, venue..."
          :class="[
            'w-full pl-9 pr-4 py-2 rounded-xl text-xs border outline-none transition-colors',
            darkMode
              ? 'bg-gray-800 border-gray-700 text-gray-100 focus:border-emerald-500'
              : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white focus:border-[#14532d]'
          ]"
        />
      </div>
      <select
        v-model="statusFilter"
        :class="[
          'px-3.5 py-2 rounded-xl text-xs font-semibold border outline-none transition-colors',
          darkMode
            ? 'bg-gray-800 border-gray-700 text-gray-100 focus:border-emerald-500'
            : 'bg-slate-50 border-slate-200 text-slate-700 focus:bg-white focus:border-[#14532d]'
        ]"
      >
        <option v-for="st in statusOptions" :key="st" :value="st">
          Status: {{ st }}
        </option>
      </select>
    </div>

    <!-- Table -->
    <div :class="['rounded-2xl border overflow-hidden', darkMode ? 'bg-gray-900/60 border-gray-700' : 'bg-white border-slate-200 shadow-xs']">
      <div v-if="loading && requests.length === 0" class="p-10 text-center text-xs text-slate-500">
        <i class="fa fa-spinner fa-spin text-emerald-700 text-lg mb-2 block"></i>
        Loading ETC requests...
      </div>

      <div v-else-if="filteredRequests.length === 0" class="p-10 text-center text-xs text-slate-500">
        <i class="fa fa-inbox text-2xl text-slate-300 mb-2 block"></i>
        No ETC service requests found.
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr :class="['border-b text-[11px] uppercase tracking-wider', darkMode ? 'bg-gray-800/80 border-gray-700 text-gray-400' : 'bg-slate-50 border-slate-200 text-slate-500']">
              <th class="py-3 px-4 font-bold">Tracking ID</th>
              <th class="py-3 px-4 font-bold">Requester</th>
              <th class="py-3 px-4 font-bold">Entity / Organizer</th>
              <th class="py-3 px-4 font-bold">Service &amp; Venue</th>
              <th class="py-3 px-4 font-bold">Schedule</th>
              <th class="py-3 px-4 font-bold">Status</th>
              <th class="py-3 px-4 font-bold text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y" :class="darkMode ? 'divide-gray-800' : 'divide-slate-100'">
            <tr
              v-for="req in filteredRequests"
              :key="req.id"
              :class="['transition-colors', darkMode ? 'hover:bg-gray-800/50' : 'hover:bg-emerald-50/40']"
            >
              <td class="py-3 px-4 align-top whitespace-nowrap">
                <div class="font-mono font-black text-emerald-700">{{ req.tracking_id }}</div>
                <div :class="['text-[10px] mt-0.5', darkMode ? 'text-gray-400' : 'text-slate-400']">{{ formatDate(req.created_at) }}</div>
              </td>

              <td class="py-3 px-4 align-top">
                <div :class="['font-bold', darkMode ? 'text-white' : 'text-slate-900']">{{ req.name }}</div>
                <div :class="['text-[11px]', darkMode ? 'text-gray-400' : 'text-slate-500']">{{ req.id_number }} · {{ req.category }}</div>
                <div :class="['text-[10px] mt-0.5', darkMode ? 'text-gray-400' : 'text-slate-500']">{{ req.contact_number }} · {{ req.email }}</div>
              </td>

              <td class="py-3 px-4 align-top">
                <div :class="['font-semibold', darkMode ? 'text-gray-200' : 'text-slate-800']">
                  {{ req.organizer === 'Other' ? (req.organizer_custom || 'Other') : req.organizer }}
                </div>
              </td>

              <td class="py-3 px-4 align-top max-w-[240px]">
                <div :class="['font-bold text-emerald-700 leading-snug']">{{ req.service }}</div>
                <div :class="['text-[11px] mt-0.5', darkMode ? 'text-gray-400' : 'text-slate-500']">
                  <i class="fa fa-location-dot mr-1"></i>{{ req.location }}
                </div>
                <div v-if="req.selected_equipment?.length" class="text-[10px] text-slate-500 mt-1">
                  {{ req.selected_equipment.length }} equipment item(s)
                </div>
              </td>

              <td class="py-3 px-4 align-top whitespace-nowrap">
                <div :class="['font-semibold', darkMode ? 'text-gray-200' : 'text-slate-800']">
                  {{ formatDate(req.start_date) }} – {{ formatDate(req.end_date) }}
                </div>
                <div :class="['text-[10px]', darkMode ? 'text-gray-400' : 'text-slate-500']">
                  {{ req.start_time }} – {{ req.end_time }} ({{ req.duration_days }}d)
                </div>
              </td>

              <td class="py-3 px-4 align-top whitespace-nowrap">
                <span :class="['inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border', statusBadgeClass(req.status)]">
                  {{ req.status }}
                </span>
              </td>

              <td class="py-3 px-4 align-top whitespace-nowrap text-right">
                <div class="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold cursor-pointer transition-colors"
                    @click="openDetails(req)"
                  >
                    <i class="fa fa-eye mr-1"></i>View / Update
                  </button>
                  <button
                    type="button"
                    class="px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer transition-colors"
                    :disabled="deletingId === req.id"
                    title="Delete Request"
                    @click="deleteRequest(req)"
                  >
                    <i :class="['fa', deletingId === req.id ? 'fa-spinner fa-spin' : 'fa-trash']"></i>
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Detail & Status Update Modal -->
    <div
      v-if="selectedRequest"
      class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      @click.self="closeDetails"
    >
      <div :class="['w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden max-h-[90vh] flex flex-col', darkMode ? 'bg-gray-900 border-gray-700 text-gray-100' : 'bg-white border-slate-200 text-slate-800']">
        <!-- Modal Header -->
        <div class="px-5 py-4 bg-[#14532d] text-white flex items-center justify-between">
          <div>
            <div class="text-[11px] uppercase tracking-wider text-emerald-200 font-bold">ETC Service Request</div>
            <div class="text-base font-black font-mono tracking-wider">{{ selectedRequest.tracking_id }}</div>
          </div>
          <button type="button" class="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer flex items-center justify-center" @click="closeDetails">
            <i class="fa fa-times"></i>
          </button>
        </div>

        <!-- Modal Body -->
        <div class="p-5 overflow-y-auto space-y-4 text-xs">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div class="text-slate-400 font-semibold">Requester</div>
              <div class="font-bold mt-0.5">{{ selectedRequest.name }}</div>
            </div>
            <div>
              <div class="text-slate-400 font-semibold">ID Number / Category</div>
              <div class="font-bold mt-0.5">{{ selectedRequest.id_number }} · {{ selectedRequest.category }}</div>
            </div>
            <div>
              <div class="text-slate-400 font-semibold">Contact Number</div>
              <div class="font-bold mt-0.5">{{ selectedRequest.contact_number }}</div>
            </div>
            <div>
              <div class="text-slate-400 font-semibold">Email</div>
              <div class="font-bold mt-0.5">{{ selectedRequest.email }}</div>
            </div>
            <div class="sm:col-span-2">
              <div class="text-slate-400 font-semibold">Entity / Organizer</div>
              <div class="font-bold mt-0.5">
                {{ selectedRequest.organizer === 'Other' ? (selectedRequest.organizer_custom || 'Other') : selectedRequest.organizer }}
              </div>
            </div>
            <div class="sm:col-span-2">
              <div class="text-slate-400 font-semibold">Service Requested</div>
              <div class="font-bold text-emerald-700 mt-0.5">{{ selectedRequest.service }}</div>
            </div>
            <div>
              <div class="text-slate-400 font-semibold">Schedule</div>
              <div class="font-bold mt-0.5">
                {{ formatDate(selectedRequest.start_date) }} – {{ formatDate(selectedRequest.end_date) }}
                ({{ selectedRequest.start_time }} – {{ selectedRequest.end_time }}, {{ selectedRequest.duration_days }}d)
              </div>
            </div>
            <div>
              <div class="text-slate-400 font-semibold">Location / Venue</div>
              <div class="font-bold mt-0.5">{{ selectedRequest.location }}</div>
            </div>
            <div class="sm:col-span-2">
              <div class="text-slate-400 font-semibold">Activity / Reason</div>
              <div class="mt-0.5 whitespace-pre-wrap">{{ selectedRequest.reason }}</div>
            </div>
            <div v-if="selectedRequest.selected_equipment?.length || selectedRequest.custom_equipment" class="sm:col-span-2">
              <div class="text-slate-400 font-semibold mb-1">Requested Equipment</div>
              <div class="flex flex-wrap gap-1.5">
                <span
                  v-for="eq in selectedRequest.selected_equipment"
                  :key="eq"
                  class="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
                >
                  {{ eq }}
                </span>
                <span
                  v-if="selectedRequest.custom_equipment"
                  class="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold"
                >
                  Other: {{ selectedRequest.custom_equipment }}
                </span>
              </div>
            </div>
          </div>

          <!-- Admin Update Section -->
          <div class="pt-4 border-t border-slate-200 space-y-3">
            <div>
              <label class="block font-bold mb-1">Request Status</label>
              <select
                v-model="editStatus"
                :class="[
                  'w-full px-3 py-2 rounded-xl border text-xs font-semibold outline-none',
                  darkMode ? 'bg-gray-800 border-gray-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-800'
                ]"
              >
                <option v-for="st in editableStatusOptions" :key="st" :value="st">{{ st }}</option>
              </select>
            </div>
            <div>
              <label class="block font-bold mb-1">Admin / ETC Remarks</label>
              <textarea
                v-model="editNotes"
                rows="3"
                placeholder="Add remarks, release notes, or inspection feedback..."
                :class="[
                  'w-full px-3 py-2 rounded-xl border text-xs outline-none resize-none',
                  darkMode ? 'bg-gray-800 border-gray-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-800'
                ]"
              ></textarea>
            </div>
          </div>
        </div>

        <!-- Modal Footer -->
        <div class="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 bg-slate-50 hover:bg-slate-100 cursor-pointer"
            @click="closeDetails"
          >
            Cancel
          </button>
          <button
            type="button"
            class="px-4 py-2 rounded-xl bg-[#14532d] hover:bg-[#166534] text-white text-xs font-bold border-0 cursor-pointer inline-flex items-center gap-1.5"
            :disabled="saving"
            @click="saveRequestUpdate"
          >
            <i v-if="saving" class="fa fa-spinner fa-spin"></i>
            Save Changes
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
