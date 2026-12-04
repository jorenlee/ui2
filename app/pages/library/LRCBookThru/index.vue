<script setup>
import { onMounted, onBeforeUnmount, ref, computed, watch } from "vue";
import scheduleJSON from "./schedule.json";
import VueDatePicker from "@vuepic/vue-datepicker";
import moment from "moment";
import "./css/main.css";
import _ from "lodash";
const config = useRuntimeConfig();
const endpoint = ref(config.public.apiUrl);
const title = ["LRC Book Thru", "(lrc)", "Book Thru"];
const timeSelection = ref(scheduleJSON.timeSelection);

// ✅ Loading State
const isLoading = ref(true);
const isSubmitting = ref(false);

// ✅ Data States
const schedulesListsData = ref([]);
const books = ref([]);
const searchForAvailableBooks = ref("");
let highlightedDates = ref([]);
const minDate = ref(new Date());
const yearRange = computed(() => {
  const currentYear = minDate.value.getFullYear();
  const futureYears = (highlightedDates.value || [])
    .map((d) => moment(d, ["MM-DD-YYYY", moment.ISO_8601], true).year())
    .filter((y) => Number.isFinite(y) && y >= currentYear);
  const maxYear = Math.max(currentYear + 1, ...futureYears);
  return [currentYear, maxYear];
});
let currentHour = ref(moment().format("hh:mm A"));
let limitCounter = ref(0);
let allFieldsAreRequired = ref(false);

const pickedTime = ref();
let displayForm = ref(false);

let filterSearchBooks = ref([]);
let searchIconBtnClicked = ref(false);
const submissionForm = ref(true);

// ✅ Toaster notification
const toaster = ref({
  show: false,
  message: "",
  type: "success", // success, error, warning, info
});

let toasterTimer = null;
const showToaster = (message, type = "success", duration = 4000) => {
  if (toasterTimer) clearTimeout(toasterTimer);
  toaster.value.message = message;
  toaster.value.type = type;
  toaster.value.show = true;

  toasterTimer = setTimeout(() => {
    toaster.value.show = false;
  }, duration);
};

// ✅ Booking schedule info
const schedule = ref({
  date: "",
  time: [], // MUST be array
  updated_at: new Date(),
});
const info = ref({
  borrower_category: "",
  id_number: "",
  firstname: "",
  lastname: "",
  email: "",
  books: [],
  booking_date: "",
  booking_time: "",
  status: "pending",
  created_by_email: "",
  updated_at: new Date(),
});

// ✅ Ensure schedule.time is always an array
watch(() => schedule.value.time, (newVal) => {
  if (!Array.isArray(newVal)) {
    schedule.value.time = [];
  }
}, { immediate: true });

const menuList = [
  { label: "Learning Resource Center", link: "/library" },
  { label: "LRC Book Thru", link: "/library/LRCBookThru" },
  {
    label: "Online Public Access Catalog",
    link: "https://lsu-opac.follettdestiny.com",
  },
  {
    label: "Library Overview",
    link: "/library/overview",
  },
  {
    label: "Online Library Services",
    link: "/library/new-normal",
  },
  {
    label: "Library Collection",
    link: "/library/collection",
  },
  {
    label: "Library and Information Services Month",
    link: "/library",
  },
  {
    label: "Virtual Library Programs",
    link: "/library",
  },
  {
    label: "Library Gamification System",
    link: "/library",
  },
  {
    label: "Library Personnel",
    link: "/library",
  },
  {
    label: "Webinars and Workshops",
    link: "/library",
  },
  {
    label: "Library Opening Hours",
    link: "/library",
  },
  {
    label: "Privacy Policy Statement",
    link: "/library/privacy-policy",
  },
];

// ✅ Initial fetch
const fetchInitialData = async () => {
  try {
    isLoading.value = true;
    const [scheds, bookList] = await Promise.all([
      $fetch(endpoint.value + "/api/library/schedule/booking/list/"),
      $fetch(endpoint.value + "/api/library/reports/book/list/"),
    ]);
    schedulesListsData.value = scheds || [];
    books.value = bookList || [];
    highlightedDates.value = schedulesListsData.value.map((s) => s.date);
    return true;
  } catch (e) {
    console.error("Initial data fetch error:", e);
    showToaster("Failed to load data. Please refresh the page.", "error");
    return false;
  } finally {
    isLoading.value = false;
  }
};

// Refresh availability while the page is open.
let silentFetchInterval = null;
const fetchSchedulesSilently = async () => {
  try {
    const fresh = await $fetch(
      endpoint.value + "/api/library/schedule/booking/list/",
    );
    if (JSON.stringify(schedulesListsData.value) !== JSON.stringify(fresh)) {
      schedulesListsData.value = fresh || [];
      highlightedDates.value = schedulesListsData.value.map((s) => s.date);
      if (schedule.value.date) updateAvailableTimeSlots();
    }
  } catch (e) {
    // Stop polling a rejected request until the page is reloaded.
    if (e.statusCode === 401 || e.statusCode === 403) {
      clearInterval(silentFetchInterval);
      silentFetchInterval = null;
    }
    console.warn("Silent fetch failed:", e);
  }
};

// ✅ onMounted setup
onMounted(async () => {
  const loaded = await fetchInitialData();

  interval = setInterval(() => {
    currentHour.value = moment().format("HH:mm");
    if (schedule.value.date) updateAvailableTimeSlots();
  }, 1000);

  if (loaded) {
    silentFetchInterval = setInterval(() => {
      fetchSchedulesSilently();
    }, 10000);
  }
});

// ✅ Cleanup
onBeforeUnmount(() => {
  if (interval) clearInterval(interval);
  if (silentFetchInterval) clearInterval(silentFetchInterval);
});

let interval = null;

const setDate = (value) => {
  schedule.value.date = value ? moment(value).format("MM-DD-YYYY") : "";
  updateAvailableTimeSlots();
};

const formattedSelectedDate = computed(() => {
  if (!schedule.value.date) return "";
  const parsed = moment(schedule.value.date, "MM-DD-YYYY", true);
  return parsed.isValid() ? parsed.format("ddd, MMM D, YYYY") : schedule.value.date;
});

const availableSlotCount = computed(() => {
  const slots = timeSelection.value?.[0]?.time || [];
  return slots.filter((t) => isTimeAvailable(t)).length;
});

const isPickedTime = (t) =>
  Boolean(
    pickedTime.value &&
      pickedTime.value._12_hour_format_from === t._12_hour_format_from &&
      pickedTime.value._12_hour_format_to === t._12_hour_format_to
  );

const updateAvailableTimeSlots = () => {
  const today = moment().format("MM-DD-YYYY");
  const now = moment();

  const match = schedulesListsData.value.find(
    (s) => s.date === schedule.value.date,
  );

  if (!match) {
    schedule.value.time = [];
    pickedTime.value = null;
    return;
  }

  // Ensure match.time is an array
  if (!Array.isArray(match.time)) {
    console.warn("match.time is not an array:", match.time);
    schedule.value.time = [];
    pickedTime.value = null;
    return;
  }

  // Filter time slots for today (only future times) or show all for future dates
  schedule.value.time =
    match.date === today
      ? match.time.filter((t) => {
          if (!t || !t.range_from_time) return false;
          return moment(t.range_from_time, "hh:mm A").isAfter(now);
        })
      : [...match.time];

  if (pickedTime.value && !isTimeAvailable(pickedTime.value)) {
    pickedTime.value = null;
  }
};

// ✅ Improved search with debounce
const searchBooks = () => {
  if (
    !searchForAvailableBooks.value ||
    searchForAvailableBooks.value.trim() === ""
  ) {
    filterSearchBooks.value = [];
    return;
  }

  const searchTerm = searchForAvailableBooks.value.toLowerCase().trim();
  filterSearchBooks.value = books.value.filter((book) => {
    const titleMatch = book.title?.toLowerCase().includes(searchTerm);
    const authorMatch = book.author?.toLowerCase().includes(searchTerm);
    const callNumberMatch = book.call_number
      ?.toLowerCase()
      .includes(searchTerm);
    return titleMatch || authorMatch || callNumberMatch;
  });

  if (filterSearchBooks.value.length === 0) {
    showToaster("No books found matching your search.", "info", 2000);
  }
};

const listAvailableBooksBtn = () => {
  searchIconBtnClicked.value = true;
  setTimeout(() => (searchIconBtnClicked.value = false), 2000);
  searchBooks();
};

// Watch for search input changes (search as you type)
watch(searchForAvailableBooks, () => {
  if (searchForAvailableBooks.value.length >= 2) {
    searchBooks();
  } else if (searchForAvailableBooks.value.length === 0) {
    filterSearchBooks.value = [];
  }
});

// ✅ Add book from search results
const addBooks = (obj) => {
  // Check if book is already in the list
  const alreadyAdded = info.value.books.some(
    (book) => book.book_call_number === obj.call_number,
  );

  if (alreadyAdded) {
    showToaster("This book is already in your list!", "warning");
    return;
  }

  if (limitCounter.value <= 0) {
    showToaster("You have reached your borrowing limit!", "warning");
    return;
  }

  if (!obj.number_of_copies || obj.number_of_copies <= 0) {
    showToaster("This book is not available!", "error");
    return;
  }

  info.value.books.push({
    book_title: obj.title,
    book_author: obj.author,
    book_call_number: obj.call_number,
  });
  limitCounter.value--;

  showToaster(`"${obj.title}" added to your list!`, "success", 2000);
  filterSearchBooks.value = [];
  searchForAvailableBooks.value = "";
};

// ✅ Manually add empty book entry
const addManualBook = () => {
  if (limitCounter.value <= 0) {
    showToaster("You have reached your borrowing limit!", "warning");
    return;
  }

  // Add empty book entry for manual input
  info.value.books.push({
    book_title: "",
    book_author: "",
    book_call_number: "",
  });

  limitCounter.value--;
  showToaster("Book entry added. Please fill in the details.", "info", 2000);
};

// Selection stays local until booking creation reserves the requested copies.
const removeRow = (obj) => {
  _.pull(info.value.books, obj);
  limitCounter.value++;
  filterSearchBooks.value = [];
  showToaster(`"${obj.book_title || 'Book'}" removed from your list.`, "info", 2000);
};

const defaultIDNumber = () => {
  displayForm.value = true;
  info.value.id_number = "";
};

const borrowerCategoryLimit = () => {
  if (["Faculty", "Staff"].includes(info.value.borrower_category)) {
    limitCounter.value = 20;
  } else if (info.value.borrower_category === "Student") {
    limitCounter.value = 15;
  } else {
    limitCounter.value = 0;
  }

  defaultIDNumber();

  // Initialize with one empty book entry
  info.value.books = [
    { book_title: "", book_author: "", book_call_number: "" },
  ];

  // Decrease limit counter since we added one book entry
  if (limitCounter.value > 0) {
    limitCounter.value--;
  }
};

const isTimeAvailable = (t) => {
  if (!Array.isArray(schedule.value.time)) return false;

  return schedule.value.time.some(
    (s) =>
      s.range_from_time === t._12_hour_format_from &&
      s.range_to_time === t._12_hour_format_to,
  );
};

const createBtn = () => {
  submitForm();
};

// ✅ Validation helper functions
const validateSchedule = () => {
  if (!schedule.value.date) {
    showToaster("Please select a date.", "warning");
    return false;
  }
  if (!pickedTime.value) {
    showToaster("Please select a time slot.", "warning");
    return false;
  }
  return true;
};

const validatePersonalInfo = () => {
  if (!info.value.borrower_category) {
    showToaster("Please select borrower category.", "warning");
    return false;
  }

  const requiredFields = {
    id_number: "ID Number",
    firstname: "First Name",
    lastname: "Last Name",
    email: "Email"
  };

  for (const [field, label] of Object.entries(requiredFields)) {
    if (!info.value[field]) {
      showToaster(`${label} is required.`, "warning");
      return false;
    }
  }
  return true;
};

const validateBooks = () => {
  if (info.value.books.length === 0) {
    showToaster("Please add at least one book to borrow.", "warning");
    return false;
  }

  const emptyBook = info.value.books.find(
    (book) => !book.book_title || !book.book_author || !book.book_call_number
  );

  if (emptyBook) {
    showToaster("Please fill in all book details (Title, Author, Call Number).", "warning");
    return false;
  }
  return true;
};

// ✅ Scroll to top helper
const scrollToTop = () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
};

// ✅ Reset form after successful submission
const resetForm = () => {
  info.value = {
    borrower_category: "",
    id_number: "",
    firstname: "",
    lastname: "",
    email: "",
    books: [],
    booking_date: "",
    booking_time: "",
    status: "pending",
    created_by_email: "",
    updated_at: new Date(),
  };

  schedule.value.date = "";
  pickedTime.value = null;
  limitCounter.value = 0;
  displayForm.value = false;
  searchForAvailableBooks.value = "";
  filterSearchBooks.value = [];
};

// ✅ Submit form
const submitForm = async () => {
  // Run all validations
  if (!validateSchedule() || !validatePersonalInfo() || !validateBooks()) {
    scrollToTop();
    return;
  }

  // Prevent double submission
  if (isSubmitting.value) return;

  isSubmitting.value = true;

  // Prepare booking data
  info.value.booking_date = schedule.value.date;
  info.value.booking_time = `${pickedTime.value._12_hour_format_from} - ${pickedTime.value._12_hour_format_to}`;
  info.value.created_by_email = info.value.email;

  try {
    const response = await $fetch(endpoint.value + "/api/library/booking/create/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: info.value,
    });

    if (response.status === "errors") {
      allFieldsAreRequired.value = true;
      setTimeout(() => (allFieldsAreRequired.value = false), 10000);
      showToaster("Please check all required fields.", "error");
      scrollToTop();
    } else {
      await submitAppointmentToGmail();
      submissionForm.value = false;
      showToaster("🎉 Appointment booked successfully! Check your email for confirmation.", "success", 5000);
      scrollToTop();

      // Reset form after successful submission
      setTimeout(() => {
        resetForm();
      }, 1000);
    }
  } catch (error) {
    console.error("Submission error:", error);
    const errors = error.data;
    const message = errors?.booking_time?.[0] || errors?.books?.[0]
      || "Failed to submit appointment. Please try again.";
    showToaster(message, "error");
    await fetchInitialData();
    scrollToTop();
  } finally {
    isSubmitting.value = false;
  }
};

const submitAppointmentToGmail = async () => {
  try {
    await $fetch(endpoint.value + "/api/library/submit-appointment-to-gmail/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: info.value,
    });
  } catch (error) {
    console.error("Failed to send email notification:", error);
    // Don't show error to user since booking was successful
  }
};
</script>

<template>
  <div>
    <!-- Toaster Notification -->
    <transition name="fade">
      <div
        v-if="toaster.show"
        class="fixed top-5 right-5 z-[100] px-4 py-3.5 rounded-xl shadow-2xl border text-xs font-semibold flex items-center gap-3 max-w-sm animate-slide-in"
        :class="{
          'bg-emerald-900 border-emerald-700 text-white': toaster.type === 'success',
          'bg-rose-700 border-rose-600 text-white': toaster.type === 'error',
          'bg-slate-800 border-slate-700 text-white': toaster.type === 'info',
          'bg-amber-600 border-amber-500 text-white': toaster.type === 'warning',
        }"
      >
        <i
          class="fa text-base shrink-0"
          :class="{
            'fa-check-circle': toaster.type === 'success',
            'fa-exclamation-circle': toaster.type === 'error',
            'fa-info-circle': toaster.type === 'info',
            'fa-exclamation-triangle': toaster.type === 'warning',
          }"
        ></i>
        <span class="flex-1 leading-snug">{{ toaster.message }}</span>
        <button
          type="button"
          class="text-white/80 hover:text-white cursor-pointer border-0 bg-transparent p-0.5"
          @click="toaster.show = false"
          aria-label="Dismiss notification"
        >
          <i class="fa fa-times"></i>
        </button>
      </div>
    </transition>

    <div class="bg-gray-50">
      <Header />
      <div class="">
        <div class="">
          <div class="relative">
            <img
              src="https://lsu-media-styles.sgp1.digitaloceanspaces.com/about.jpg"
              class="align-top w-full h-auto lg:object-fill lg:block hidden"
            />
            <img
              src="https://raw.githubusercontent.com/jorenlee/lsu-public-images/main/images/images/banners/green-tones-gradient-background_23-2148374436.png"
              class="align-top w-full h-36 object-none lg:hidden block"
            />
            <div
              class="pt-10 absolute top-1/2 transform -translate-y-1/2 w-full"
            >
              <h1
                class="font-bold uppercase text-white lg:text-2xl text-lg w-11/12 mx-auto"
              >
                {{ title[0] }}
              </h1>
            </div>
            <div class="pt-2.5 pb-3 shadow-lg">
              <div class="w-11/12 mx-auto flex justify-between">
                <ul class="flex lasalle-green-text capitalize text-xs">
                  <li>
                    <a href="/" class=""> Home </a>
                  </li>
                  <li class="flex items-center">
                    <i class="fas fa-caret-right mx-1.5 mt-0.5"></i>
                    <a href="/library" class="mr-1 flex"> Library </a>
                  </li>
                  <li class="flex items-center">
                    <i class="fas fa-caret-right mx-1.5 mt-0.5"></i>
                    <a href="/library/LRCBookThru" class="mr-1 flex">
                      <span class="lg:flex hidden ml-1"> LRC Book Thru</span>
                      <span class="lg:hidden flex"> LRC Book Thru</span>
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div class="lg:flex gap-5 lg:px-5 px-2 mx-auto">
          <div class="shadow lg:w-4/12 my-5 bg-white overflow-hidden">
            <DynamicSideMenu :items="menuList" title="Sub Pages" />
          </div>

          <div class="w-full">
            <div
              v-if="!submissionForm"
              class="lg:flex gap-10 rounded-4xl bg-white lg:px-14 px-3 py-1 w-fit mx-auto lg:my-10 shadow-sm rounded-xl"
            >
              <div class="flex items-center">
                <img
                  src="https://raw.githubusercontent.com/jorenlee/lsu-public-images/main/images/images/icons/check-mark-icon-isolated-on-white-background-vector-26464923.jpg"
                  class="lg:w-44 w-20 mx-auto lg:mt-0 mt-14"
                />
              </div>
              <div
                class="text-xl text-green-900 text-center w-fit mx-auto lg:py-20 py-5"
              >
                <h1 class="font-bold text-3xl">Thanks for submitting!</h1>
                <p class="font-light pt-3 pb-10">
                  your appointment request has been sent!
                </p>
                <p class="font-light italic mb-10">Please Check your Email.</p>
                <a
                  href="https://lsu.edu.ph/library"
                  class="bg-green-800 text-white rounded-3xl py-1.5 px-10 lg:mb-0 mb-5 mx-auto block w-fit"
                  >Go Back to LRC</a
                >
              </div>
            </div>
            <div
              v-if="submissionForm"
              class="text-xs lg:my-5 my-3 bg-white shadow-md rounded-xl border border-slate-200 overflow-hidden"
            >
              <div>
                <!-- La Salle Branded Card Header -->
                <div
                  class="bg-gradient-to-r from-[#064e3b] via-[#087830] to-[#0b5c28] px-5 py-3.5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b-2 border-[#f4ca16]"
                >
                  <div class="flex items-center gap-2.5">
                    <span class="w-8 h-8 rounded-lg bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                      <i class="fa fa-book-open text-sm text-[#f4ca16]"></i>
                    </span>
                    <div>
                      <h2 class="text-sm sm:text-base font-extrabold uppercase tracking-wide leading-tight">
                        LRC Book Thru Appointment
                      </h2>
                      <p class="text-[11px] text-emerald-100/90">
                        Learning Resource Center · La Salle University Ozamiz
                      </p>
                    </div>
                  </div>
                  <div
                    v-if="schedule.date || pickedTime"
                    class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-semibold text-white w-fit"
                  >
                    <i class="fa fa-calendar-check text-[#f4ca16]"></i>
                    <span>{{ formattedSelectedDate || 'Select date' }}</span>
                    <span v-if="pickedTime" class="text-emerald-200">•</span>
                    <span v-if="pickedTime">{{ pickedTime._12_hour_format_from }} – {{ pickedTime._12_hour_format_to }}</span>
                  </div>
                </div>

                <form v-on:submit.prevent="createBtn" class="p-3 sm:p-5 pb-12 sm:pb-5 space-y-4 sm:space-y-5">
                  <!-- COMPACT CALENDAR & TIME SLOT PICKER -->
                  <div v-if="isLoading" class="flex justify-center items-center py-8">
                    <div class="border border-slate-200 rounded-xl w-full max-w-md py-10 px-6 bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600">
                      <svg
                        class="animate-spin h-7 w-7 text-[#087830]"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          class="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          stroke-width="4"
                        ></circle>
                        <path
                          class="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8h4z"
                        />
                      </svg>
                      <p class="text-xs font-semibold tracking-wide text-[#064e3b]">
                        Scanning available LRC schedules...
                      </p>
                    </div>
                  </div>

                  <div v-else class="grid grid-cols-1 xl:grid-cols-[auto_1fr] gap-4 items-stretch">
                    <!-- DATE CARD -->
                    <div class="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden flex flex-col">
                      <div class="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
                        <div class="flex items-center gap-2">
                          <span class="w-5 h-5 rounded-full bg-[#087830] text-white text-[10px] font-bold flex items-center justify-center">
                            1
                          </span>
                          <span class="font-bold text-xs text-[#064e3b] uppercase tracking-wider">
                            Select Date
                          </span>
                        </div>
                        <div class="flex items-center gap-2.5 text-[10px] text-slate-500 font-medium">
                          <span class="inline-flex items-center gap-1">
                            <span class="w-2 h-2 rounded-xs bg-[#087830] inline-block"></span> Open
                          </span>
                          <span class="inline-flex items-center gap-1">
                            <span class="w-2 h-2 rounded-xs bg-slate-300 inline-block"></span> Closed
                          </span>
                        </div>
                      </div>
                      <div class="p-2 sm:p-3 flex-1 flex items-center justify-center bg-white overflow-hidden">
                        <div class="lsu-datepicker-wrap w-full sm:w-auto flex justify-center">
                          <VueDatePicker
                            v-model="schedule.date"
                            inline
                            :enable-time-picker="false"
                            name="date"
                            auto-apply
                            :highlight="highlightedDates"
                            @update:model-value="setDate(schedule.date)"
                            :year-range="yearRange"
                            :disabled-week-days="[0, 7]"
                            week-start="0"
                            :allowed-dates="highlightedDates"
                            :min-date="minDate"
                          />
                        </div>
                      </div>
                    </div>

                    <!-- TIME SLOT CARD -->
                    <div class="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
                      <div class="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                          <span class="w-5 h-5 rounded-full bg-[#087830] text-white text-[10px] font-bold flex items-center justify-center">
                            2
                          </span>
                          <span class="font-bold text-xs text-[#064e3b] uppercase tracking-wider">
                            Select Time Slot
                          </span>
                        </div>
                        <div class="flex items-center gap-2">
                          <span
                            v-if="schedule.date"
                            class="px-2.5 py-0.5 rounded-full text-[10px] font-bold border"
                            :class="
                              availableSlotCount > 0
                                ? 'bg-emerald-50 text-[#087830] border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            "
                          >
                            {{ formattedSelectedDate }} · {{ availableSlotCount }} available
                          </span>
                          <span
                            v-else
                            class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200"
                          >
                            Choose a highlighted date first
                          </span>
                        </div>
                      </div>

                      <div class="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-center">
                        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2">
                          <label
                            v-for="(t, i) in timeSelection[0].time"
                            :key="i"
                            :for="`slot-${i}`"
                            class="relative flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 py-2 rounded-lg border text-[10.5px] sm:text-[11px] transition-all select-none whitespace-nowrap"
                            :class="
                              isPickedTime(t)
                                ? 'bg-[#087830] text-white border-[#064e3b] shadow-sm ring-2 ring-emerald-600/25 font-bold cursor-pointer'
                                : isTimeAvailable(t)
                                ? 'bg-white text-slate-700 border-emerald-200 hover:border-[#087830] hover:bg-emerald-50/70 hover:text-[#064e3b] font-semibold cursor-pointer'
                                : 'bg-slate-50 text-slate-400 border-slate-200/80 opacity-60 cursor-not-allowed font-normal'
                            "
                          >
                            <input
                              type="radio"
                              name="time"
                              :value="t"
                              class="sr-only"
                              v-model="pickedTime"
                              v-if="isTimeAvailable(t)"
                              :id="`slot-${i}`"
                              required
                            />
                            <input
                              type="radio"
                              class="sr-only"
                              disabled
                              v-else
                            />
                            <i
                              class="fa text-[10px] shrink-0"
                              :class="
                                isPickedTime(t)
                                  ? 'fa-check-circle text-[#f4ca16]'
                                  : isTimeAvailable(t)
                                  ? 'fa-clock text-[#087830]'
                                  : 'fa-ban text-slate-300'
                              "
                            ></i>
                            <span>
                              {{ t._12_hour_format_from }} – {{ t._12_hour_format_to }}
                            </span>
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                  <!-- Borrower Category and Form Section - Hidden while loading -->
                  <div v-if="!isLoading" class="space-y-4">
                    <div class="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                      <div class="flex items-center gap-2 mb-3 pb-2 border-b border-slate-200/80">
                        <span class="w-5 h-5 rounded-full bg-[#087830] text-white text-[10px] font-bold flex items-center justify-center">
                          3
                        </span>
                        <span class="font-bold text-xs text-[#064e3b] uppercase tracking-wider">
                          Borrower Information
                        </span>
                      </div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        <div>
                          <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                            Borrower Category <span class="text-rose-500">*</span>
                          </label>
                          <select
                            v-model="info.borrower_category"
                            name="borrower_category"
                            class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize cursor-pointer"
                            required
                            @change="borrowerCategoryLimit()"
                          >
                            <option value="" disabled selected hidden>
                              Select Category
                            </option>
                            <option value="Faculty">Faculty</option>
                            <option value="Staff">Staff</option>
                            <option value="Student">Student</option>
                          </select>
                        </div>

                        <div v-if="displayForm">
                          <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                            ID Number <span class="text-rose-500">*</span>
                          </label>
                          <input
                            class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize"
                            v-model="info.id_number"
                            placeholder="ID Number"
                            type="text"
                            required
                          />
                        </div>

                        <div v-if="displayForm">
                          <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                            First Name <span class="text-rose-500">*</span>
                          </label>
                          <input
                            class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize"
                            v-model="info.firstname"
                            placeholder="First Name"
                            type="text"
                            required
                          />
                        </div>

                        <div v-if="displayForm">
                          <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                            Last Name <span class="text-rose-500">*</span>
                          </label>
                          <input
                            class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize"
                            v-model="info.lastname"
                            placeholder="Last Name"
                            type="text"
                            required
                          />
                        </div>

                        <div v-if="displayForm">
                          <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                            Email <span class="text-rose-500">*</span>
                          </label>
                          <input
                            class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15"
                            v-model="info.email"
                            placeholder="name@lsu.edu.ph"
                            type="email"
                            required
                          />
                        </div>
                      </div>
                    </div>
                    <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                      <div class="bg-emerald-50/70 border border-emerald-200/80 border-l-4 border-l-[#087830] p-3.5 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div class="flex items-start gap-3">
                          <i class="fa fa-info-circle text-[#087830] text-lg mt-0.5 shrink-0"></i>
                          <div>
                            <p class="text-[#064e3b] text-xs font-bold mb-0.5">
                              Search for Available Books
                            </p>
                            <p class="text-slate-600 text-xs">
                              Open
                              <a
                                class="font-bold text-[#087830] underline hover:text-[#064e3b]"
                                target="_blank"
                                href="https://security.follettsoftware.com/aasp/service/sso/mmform/show"
                              >
                                LSU EISI
                              </a>
                              for available resources or search below.
                              <span v-if="!displayForm" class="italic text-emerald-700">
                                (Please select borrower category first)
                              </span>
                            </p>
                          </div>
                        </div>
                        <div v-if="limitCounter > 0" class="shrink-0">
                          <span class="inline-flex items-center gap-1.5 bg-[#087830] text-white px-3 py-1 rounded-full text-[11px] font-bold shadow-xs">
                            <i class="fa fa-book text-[#f4ca16]"></i>
                            Remaining Limit: {{ limitCounter }}
                          </span>
                        </div>
                      </div>
                      <div v-if="limitCounter > 0" class="space-y-3">
                        <div class="lg:w-9/12 mx-auto">
                          <div
                            class="flex shadow-xs rounded-xl overflow-hidden border border-[#087830] bg-white focus-within:ring-2 focus-within:ring-emerald-700/20"
                          >
                            <div class="relative flex-1">
                              <input
                                v-model="searchForAvailableBooks"
                                placeholder="Search by title, author, or call number..."
                                class="text-xs text-slate-800 px-3.5 py-2.5 w-full focus:outline-none"
                                @keyup.enter.prevent="listAvailableBooksBtn"
                              />
                              <i
                                v-if="searchForAvailableBooks"
                                @click="
                                  searchForAvailableBooks = '';
                                  filterSearchBooks = [];
                                "
                                class="fa fa-times absolute right-3 top-1/2 transform -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              ></i>
                            </div>
                            <button
                              type="button"
                              @click="listAvailableBooksBtn"
                              class="bg-[#087830] hover:bg-[#064e3b] text-white px-5 transition-colors cursor-pointer border-0 flex items-center gap-1.5 text-xs font-bold"
                            >
                              <i class="fa fa-search"></i>
                              <span class="hidden lg:inline">Search</span>
                            </button>
                          </div>
                          <p
                            class="text-[11px] text-slate-500 mt-1.5 text-center italic"
                          >
                            <i class="fa fa-info-circle mr-1 text-[#087830]"></i>
                            Search automatically as you type (minimum 2 characters)
                          </p>
                        </div>
                        <div
                          class="bg-white text-slate-800 border border-slate-200 rounded-xl overflow-hidden shadow-xs"
                        >
                          <div class="appointment-lists mx-auto text-xs">
                            <div class="">
                              <!-- Search Results Header -->
                              <div
                                v-if="filterSearchBooks.length > 0"
                                class="header w-full bg-gradient-to-r from-green-800 to-green-700 text-white lg:flex hidden items-center"
                              >
                                <ul
                                  class="lg:flex w-full justify-center text-center whitespace-nowrap uppercase font-semibold"
                                >
                                  <li
                                    class="border-r border-green-600 py-3 px-2 w-full"
                                  >
                                    <i class="fa fa-book mr-2"></i>Title
                                  </li>
                                  <li
                                    class="border-r border-green-600 py-3 px-2 w-full"
                                  >
                                    <i class="fa fa-user mr-2"></i>Author
                                  </li>
                                  <li
                                    class="border-r border-green-600 py-3 px-2 w-full"
                                  >
                                    <i class="fa fa-barcode mr-2"></i>Call
                                    Number
                                  </li>
                                  <li
                                    class="border-r border-green-600 py-3 px-2 w-full"
                                  >
                                    <i class="fa fa-copy mr-2"></i>Copies
                                  </li>
                                  <!-- <li class="py-3 px-2 lg:w-52">
                                  <i class="fa fa-check-circle mr-2"></i>Action
                                </li> -->
                                </ul>
                              </div>
                              <!-- Search Results -->
                              <div
                                class="w-full rows max-h-96 overflow-y-auto"
                                v-if="filterSearchBooks.length > 0"
                              >
                                <ul
                                  class="lg:flex w-full justify-center lg:text-center h-auto border-b border-gray-200 lg:py-0 py-5 hover:bg-green-50 transition-colors duration-150"
                                  v-for="(b, i) in _.orderBy(
                                    filterSearchBooks,
                                    'id',
                                    'asc',
                                  )"
                                  :key="i"
                                  :class="
                                    i % 2 ? 'lg:bg-gray-50' : 'lg:bg-white'
                                  "
                                >
                                  <li
                                    class="px-2 w-full lg:flex items-center justify-evenly lg:border-r border-gray-200 lg:h-10 lg:mb-0 mb-2 lg:gap-0 gap-5"
                                  >
                                    <span class="font-bold lg:hidden"
                                      >Title:</span
                                    >
                                    {{ b.title }}
                                  </li>
                                  <li
                                    class="px-2 w-full flex items-center lg:justify-evenly lg:border-r border-gray-200 lg:h-10 lg:gap-0 gap-5"
                                  >
                                    <span class="font-bold lg:hidden"
                                      >Author:</span
                                    >{{ b.author }}
                                  </li>
                                  <li
                                    class="px-2 w-full flex items-center lg:justify-evenly lg:border-r border-gray-200 lg:h-10 lg:gap-0 gap-5"
                                  >
                                    <span class="font-bold lg:hidden"
                                      >Call Number:</span
                                    >{{ b.call_number }}
                                  </li>
                                  <li
                                    class="px-2 w-full flex items-center lg:justify-evenly lg:border-r border-gray-200 lg:h-10 lg:mb-0 mb-5 lg:gap-0 gap-5"
                                  >
                                    <span class="font-bold lg:hidden"
                                      >Number of Copies:</span
                                    >{{ b.number_of_copies }}
                                  </li>
                                  <!-- <li
                                  class="px-2 lg:w-52 lg:h-10 flex items-center justify-center gap-2"
                                  v-if="b.number_of_copies > 0"
                                >
                                  <span
                                    class="bg-green-500 text-white font-semibold px-3 py-1 rounded-full text-[10px] lg:border-0 border-white border flex items-center gap-1"
                                  >
                                    <i class="fa fa-check-circle"></i>
                                    Available
                                  </span>
                                  <button
                                    @click="addBooks(b)"
                                    class="bg-gradient-to-r from-yellow-500 to-yellow-600 text-white hover:from-yellow-600 hover:to-yellow-700 font-bold px-3 py-1.5 rounded-lg uppercase shadow-lg cursor-pointer text-[10px] transition-all duration-200 transform hover:scale-105 flex items-center gap-1"
                                  >
                                    <i class="fa fa-plus"></i>
                                    Add to List
                                  </button>
                                </li> -->
                                  <!-- <li
                                  class="px-2 lg:w-52 lg:h-10 lg:mb-0 mb-3 flex items-center justify-center"
                                  v-if="b.number_of_copies === 0"
                                >
                                  <span
                                    class="bg-red-500 text-white font-semibold px-3 py-1 rounded-full whitespace-nowrap border border-white flex items-center gap-1"
                                  >
                                    <i class="fa fa-times-circle"></i>
                                    Not Available
                                  </span>
                                </li> -->
                                </ul>
                              </div>
                              <!-- No Results Message -->
                              <div
                                v-if="
                                  filterSearchBooks.length === 0 &&
                                  searchForAvailableBooks !== '' &&
                                  searchForAvailableBooks.length >= 2
                                "
                                class="text-center py-10 px-4"
                              >
                                <i
                                  class="fa fa-search text-4xl text-gray-300 mb-3"
                                ></i>
                                <p class="text-gray-500 font-medium">
                                  No books found matching "{{
                                    searchForAvailableBooks
                                  }}"
                                </p>
                                <p class="text-gray-400 text-xs mt-2">
                                  Try searching with different keywords
                                </p>
                              </div>

                              <!-- Initial State Message -->
                              <div
                                v-if="
                                  filterSearchBooks.length === 0 &&
                                  searchForAvailableBooks === ''
                                "
                                class="text-center py-10 px-4"
                              >
                                <i
                                  class="fa fa-book text-4xl text-green-200 mb-3"
                                ></i>
                                <p class="text-gray-500 font-medium">
                                  Start searching for books
                                </p>
                                <p class="text-gray-400 text-xs mt-2">
                                  Enter at least 2 characters to search
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div
                        class="p-3 sm:p-4 border border-slate-200 bg-slate-50/50 rounded-xl"
                        v-if="info.books.length > 0"
                      >
                        <div
                          class="bg-[#064e3b] text-white rounded-lg px-3.5 sm:px-4 py-2.5 mb-3 flex items-center justify-between gap-2"
                        >
                          <p class="font-bold flex items-center gap-2 text-[11px] sm:text-xs uppercase tracking-wider">
                            <i class="fa fa-list-alt text-[#f4ca16] shrink-0"></i>
                            <span>Final List of Books to be Borrowed</span>
                          </p>
                          <span
                            class="bg-white text-[#064e3b] px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {{ info.books.length }}
                            {{ info.books.length === 1 ? "book" : "books" }}
                          </span>
                        </div>
                        <div class="space-y-2.5">
                          <div
                            class="grid grid-cols-1 lg:grid-cols-[auto_1.4fr_1fr_0.8fr_auto] items-end gap-2.5 p-3 relative bg-white rounded-xl border border-slate-200 border-l-4 border-l-[#087830] shadow-xs"
                            v-for="(b, i) in info.books"
                            :key="i"
                          >
                            <div class="flex items-center justify-between gap-2 lg:self-center">
                              <div class="flex items-center gap-2">
                                <div
                                  class="flex items-center justify-center bg-[#087830] text-white rounded-full h-7 w-7 font-bold text-xs shrink-0"
                                >
                                  {{ i + 1 }}
                                </div>
                                <span class="lg:hidden text-xs font-bold text-slate-700">Book #{{ i + 1 }}</span>
                              </div>
                              <button
                                type="button"
                                class="lg:hidden flex items-center justify-center bg-rose-50 hover:bg-rose-600 border border-rose-200 hover:border-rose-600 text-rose-600 hover:text-white rounded-lg h-7 w-7 transition-colors cursor-pointer"
                                @click="removeRow(b)"
                                title="Remove this book"
                              >
                                <i class="fa fa-trash text-xs"></i>
                              </button>
                            </div>
                            <div>
                              <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                                Book Title
                              </label>
                              <input
                                class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize"
                                v-model="b.book_title"
                                placeholder="Book Title"
                                type="text"
                                required
                              />
                            </div>
                            <div>
                              <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                                Book Author
                              </label>
                              <input
                                class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize"
                                v-model="b.book_author"
                                placeholder="Book Author"
                                type="text"
                                required
                              />
                            </div>
                            <div>
                              <label class="block text-[11px] font-semibold text-slate-600 mb-1">
                                Call Number
                              </label>
                              <input
                                class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#087830] focus:ring-2 focus:ring-emerald-700/15 capitalize"
                                v-model="b.book_call_number"
                                placeholder="Call Number"
                                type="text"
                                required
                              />
                            </div>
                            <div class="hidden lg:flex justify-end lg:self-end">
                              <button
                                type="button"
                                class="flex items-center justify-center bg-rose-50 hover:bg-rose-600 border border-rose-200 hover:border-rose-600 text-rose-600 hover:text-white rounded-lg h-8 w-8 transition-colors cursor-pointer"
                                @click="removeRow(b)"
                                title="Remove this book"
                              >
                                <i class="fa fa-trash text-xs"></i>
                              </button>
                            </div>
                          </div>
                        </div>
                        <!-- Add Book Button -->
                        <div class="mt-3" v-if="limitCounter > 0">
                          <button
                            type="button"
                            class="w-full sm:w-auto justify-center bg-[#f4ca16] hover:bg-amber-400 text-[#064e3b] border border-amber-400 cursor-pointer font-extrabold uppercase text-[11px] rounded-lg px-4 py-2.5 sm:py-2 transition-colors shadow-xs flex items-center gap-1.5"
                            @click="addManualBook"
                          >
                            <i class="fa fa-plus-circle"></i> Add Another Book
                          </button>
                        </div>
                      </div>
                    </div>
                    <!-- Error Message -->
                    <transition name="fade">
                      <div
                        v-if="allFieldsAreRequired"
                        class="text-white w-full bg-rose-600 text-xs font-semibold px-4 py-3 rounded-lg text-center shadow-sm flex items-center justify-center gap-2"
                      >
                        <i class="fa fa-exclamation-triangle"></i>
                        Date, Time, and all fields are required!
                      </div>
                    </transition>

                    <!-- Submit Button -->
                    <div
                      class="pt-1 flex justify-center"
                      v-if="info.books.length > 0"
                    >
                      <button
                        type="submit"
                        :disabled="isSubmitting"
                        class="w-full sm:w-auto group relative overflow-hidden bg-[#087830] hover:bg-[#064e3b] disabled:bg-slate-400 disabled:cursor-not-allowed text-white uppercase text-xs tracking-wider rounded-xl px-8 py-3 font-extrabold shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center gap-2 sm:min-w-[230px] justify-center border-0"
                      >
                        <i
                          v-if="!isSubmitting"
                          class="fa fa-paper-plane text-[#f4ca16] group-hover:translate-x-0.5 transition-transform"
                        ></i>
                        <svg
                          v-else
                          class="animate-spin h-4 w-4 text-white"
                          xmlns="http://www.w3.org/2000/svg"
                          fill="none"
                          viewBox="0 0 24 24"
                        >
                          <circle
                            class="opacity-25"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            stroke-width="4"
                          ></circle>
                          <path
                            class="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                          ></path>
                        </svg>
                        <span>{{ isSubmitting ? 'Submitting...' : 'Submit Appointment' }}</span>
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div></div>
      <div>
        <div id="fb-root"></div>
        <div id="fb-customer-chat-library" class="fb-customerchat"></div>
      </div>
      <Footer />
    </div>
  </div>
</template>

<style scoped>
.sub-header {
  background: url("https://raw.githubusercontent.com/jorenlee/lsu-public-images/main/images/banners/LMC/LMCBanner.png");
  background-position: center;
  background-size: 100% 100%;
}

input[type="radio"]:disabled {
  background-color: #e2e2e2;
  accent-color: #e2e2e2;
}

input[type="radio"] {
  color: #087830;
  outline: none;
  box-shadow: none;
}

.lsu-datepicker-wrap :deep(.dp__main) {
  font-family: inherit;
  width: 100%;
  --dp-cell-size: 38px;
  --dp-cell-padding: 3px;
  --dp-menu-min-width: 100%;
  --dp-font-size: 0.85rem;
}

@media (min-width: 640px) {
  .lsu-datepicker-wrap :deep(.dp__main) {
    width: auto;
    --dp-cell-size: 46px;
    --dp-cell-padding: 6px;
    --dp-menu-min-width: 344px;
    --dp-font-size: 0.92rem;
  }
}

.lsu-datepicker-wrap :deep(.dp__theme_light) {
  --dp-primary-color: #064e3b;
  --dp-primary-text-color: #ffffff;
  --dp-secondary-color: #64748b;
  --dp-border-color: #e2e8f0;
  --dp-menu-border-color: transparent;
  --dp-hover-color: #d1fae5;
  --dp-hover-text-color: #064e3b;
  --dp-highlight-color: #087830;
  --dp-disabled-color: #f8fafc;
  --dp-disabled-color-text: #94a3b8;
  --dp-icon-color: #334155;
}

.lsu-datepicker-wrap :deep(.dp__menu) {
  border: 0;
  box-shadow: none;
  padding: 2px;
  width: 100%;
}

.lsu-datepicker-wrap :deep(.dp__month_year_row) {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 800;
  color: #064e3b;
}

.lsu-datepicker-wrap :deep(.dp__inner_nav) {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  color: #064e3b;
}

.lsu-datepicker-wrap :deep(.dp__inner_nav:hover) {
  background-color: #ecfdf5;
  color: #087830;
}

.lsu-datepicker-wrap :deep(.dp__calendar_header_item) {
  font-size: 11px;
  font-weight: 800;
  color: #475569;
  text-transform: uppercase;
  height: 30px;
  line-height: 30px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.lsu-datepicker-wrap :deep(.dp__calendar_header_separator) {
  margin: 4px 0 6px;
  height: 1px;
  background-color: #cbd5e1;
}

.lsu-datepicker-wrap :deep(.dp__calendar_item) {
  padding: 2px 1px;
  display: flex;
  justify-content: center;
}

.lsu-datepicker-wrap :deep(.dp__cell_inner) {
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 600;
  transition: transform 0.12s ease, background-color 0.15s ease, color 0.15s ease;
}

@media (min-width: 640px) {
  .lsu-datepicker-wrap :deep(.dp__cell_inner) {
    font-size: 13px;
  }
}

.lsu-datepicker-wrap :deep(.dp__cell_disabled) {
  color: #94a3b8 !important;
  background-color: #f8fafc;
  font-weight: 500;
  opacity: 0.9;
}

.lsu-datepicker-wrap :deep(.dp__cell_offset) {
  color: #cbd5e1 !important;
  background-color: transparent;
}

.lsu-datepicker-wrap :deep(.dp__cell_highlight) {
  background-color: #087830;
  color: #ffffff;
  font-weight: 700;
}

.lsu-datepicker-wrap :deep(.dp__cell_highlight:hover) {
  background-color: #065f46;
  color: #ffffff;
}

.lsu-datepicker-wrap :deep(.dp__active_date) {
  background-color: #064e3b;
  color: #ffffff;
  font-weight: 800;
  box-shadow: 0 0 0 2.5px #f4ca16;
}

/* Toaster Animations */
.fade-enter-active,
.fade-leave-active {
  transition: all 0.3s ease;
}

.fade-enter-from {
  opacity: 0;
  transform: translateX(100px);
}

.fade-leave-to {
  opacity: 0;
  transform: translateX(100px);
}

.animate-slide-in {
  animation: slideIn 0.3s ease-out;
}

@keyframes slideIn {
  from {
    opacity: 0;
    transform: translateX(100px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

/* Smooth scrollbar for search results */
.rows::-webkit-scrollbar {
  width: 8px;
}

.rows::-webkit-scrollbar-track {
  background: #f1f1f1;
  border-radius: 10px;
}

.rows::-webkit-scrollbar-thumb {
  background: #166534;
  border-radius: 10px;
}

.rows::-webkit-scrollbar-thumb:hover {
  background: #14532d;
}

/* Loading animation */
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.animate-spin {
  animation: spin 1s linear infinite;
}
</style>
