<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'

const props = defineProps({
  draft: { type: Object, required: true },
})
const emit = defineEmits(['update:draft', 'close'])
const endpoint = useRuntimeConfig().public.apiUrl.replace(/\/+$/, '')
const storageKey = `ainimo_feedback_last_submission:${endpoint}`
const cooldownDuration = 5 * 60 * 1000
const choices = [
  { value: 'ThumbsUp', label: 'Good', icon: 'fa-thumbs-up' },
  { value: 'ThumbsDown', label: 'Needs work', icon: 'fa-thumbs-down' },
  { value: 'Suggestion', label: 'Suggestion', icon: 'fa-lightbulb' },
]
const isSubmitting = ref(false)
const submitted = ref(false)
const errorMessage = ref('')
const lastSubmissionTime = ref(0)
const clockNow = ref(Date.now())
let clockTimer = null

const selectedExperience = computed(() => props.draft.experience)
const feedbackMessage = computed({
  get: () => props.draft.message,
  set: message => emit('update:draft', { ...props.draft, message }),
})
const canSubmit = computed(() => choices.some(choice => choice.value === selectedExperience.value) &&
  feedbackMessage.value.trim().length <= 2000 &&
  (selectedExperience.value !== 'Suggestion' || feedbackMessage.value.trim().length > 0))
const remainingSeconds = computed(() => lastSubmissionTime.value
  ? Math.max(0, Math.ceil((lastSubmissionTime.value + cooldownDuration - clockNow.value) / 1000)) : 0)
const cooldownMessage = computed(() => {
  const seconds = remainingSeconds.value
  return `Please wait ${Math.floor(seconds / 60)}m ${seconds % 60}s before submitting another response.`
})

const selectExperience = (experience) => {
  if (isSubmitting.value || !choices.some(choice => choice.value === experience)) return
  emit('update:draft', { ...props.draft, experience })
  errorMessage.value = ''
}

const submitFeedback = async () => {
  if (isSubmitting.value || submitted.value) return
  errorMessage.value = ''
  clockNow.value = Date.now()
  if (!canSubmit.value) {
    errorMessage.value = 'Choose a rating, or select Suggestion and enter your comments.'
    return
  }
  if (remainingSeconds.value > 0) {
    errorMessage.value = cooldownMessage.value
    return
  }
  isSubmitting.value = true
  try {
    const result = await $fetch(`${endpoint}/api/cits/feedback/create/`, {
      method: 'POST', retry: 0,
      body: {
        feedback_experience: selectedExperience.value,
        feedback_message: feedbackMessage.value.trim(),
      },
    })
    if (result?.status !== 'created') throw new Error('Feedback was not saved')
    lastSubmissionTime.value = Date.now()
    clockNow.value = lastSubmissionTime.value
    try { localStorage.setItem(storageKey, String(lastSubmissionTime.value)) } catch {}
    submitted.value = true
    emit('update:draft', { experience: '', message: '' })
  } catch (error) {
    const fieldError = error?.data?.errors?.feedback_message?.[0] ||
      error?.data?.errors?.feedback_experience?.[0]
    errorMessage.value = typeof fieldError === 'string'
      ? fieldError : 'Your feedback could not be submitted. Please try again.'
  } finally {
    isSubmitting.value = false
  }
}

onMounted(() => {
  try {
    const saved = Number(localStorage.getItem(storageKey))
    if (Number.isFinite(saved) && saved > 0 && saved <= Date.now()) lastSubmissionTime.value = saved
  } catch {}
  clockNow.value = Date.now()
  clockTimer = setInterval(() => { clockNow.value = Date.now() }, 1000)
})
onUnmounted(() => { if (clockTimer !== null) clearInterval(clockTimer) })
</script>

<template>
  <section aria-label="Website feedback survey" class="flex-1 min-h-0 overflow-y-auto bg-white px-4 py-4 text-left">
    <div v-if="submitted" class="flex min-h-[220px] flex-col items-center justify-center gap-3 px-3 py-6 text-center" role="status">
      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700"><i class="fa fa-check" aria-hidden="true"></i></span>
      <h3 class="m-0 text-base font-bold text-emerald-950">Thank you for your feedback!</h3>
      <p class="m-0 text-xs leading-relaxed text-slate-600">Your response has been saved. You’re helping us improve the LSU website.</p>
      <button type="button" class="mt-1 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800" @click="emit('close')">Back to AInimo</button>
    </div>
    <form v-else class="mx-auto w-full max-w-xl space-y-3" @submit.prevent="submitFeedback">
      <div>
        <h3 class="m-0 text-sm font-bold text-emerald-950">How’s your website experience?</h3>
        <p class="mt-1 mb-0 text-xs leading-relaxed text-slate-600">Rate the LSU website or share an idea for improvement.</p>
      </div>
      <fieldset class="m-0 border-0 p-0">
        <legend class="mb-2 text-xs font-semibold text-slate-700">Choose your response</legend>
        <div class="grid grid-cols-3 gap-2">
          <button v-for="choice in choices" :key="choice.value" type="button"
            :aria-pressed="selectedExperience === choice.value" :disabled="isSubmitting"
            :class="['flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-semibold transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500', selectedExperience === choice.value ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-400 hover:bg-emerald-50']"
            @click="selectExperience(choice.value)">
            <i :class="['fa', choice.icon, 'text-xl']" aria-hidden="true"></i>
            <span>{{ choice.label }}</span>
          </button>
        </div>
      </fieldset>
      <div>
        <label for="ainimo-feedback-message" class="mb-1 block text-xs font-semibold text-slate-700">{{ selectedExperience === 'Suggestion' ? 'Your suggestion' : 'Comments (optional)' }}</label>
        <textarea id="ainimo-feedback-message" v-model="feedbackMessage" rows="4" maxlength="2000"
          :required="selectedExperience === 'Suggestion'" :disabled="isSubmitting"
          class="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
          placeholder="Tell us what worked or what we can improve. Please avoid personal information."></textarea>
        <div class="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span><i class="fa fa-shield-halved mr-1" aria-hidden="true"></i>Anonymous feedback</span>
          <span>{{ feedbackMessage.length }}/2000</span>
        </div>
      </div>
      <p v-if="remainingSeconds > 0" class="m-0 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">{{ cooldownMessage }}</p>
      <p v-if="errorMessage" class="m-0 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{{ errorMessage }}</p>
      <div class="flex items-center gap-2">
        <button type="submit" :disabled="isSubmitting || !canSubmit || remainingSeconds > 0"
          class="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
          <i :class="['fa', isSubmitting ? 'fa-spinner fa-spin' : 'fa-paper-plane']" aria-hidden="true"></i>
          {{ isSubmitting ? 'Submitting…' : 'Submit feedback' }}
        </button>
        <button type="button" class="rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" @click="emit('close')">Back to chat</button>
      </div>
    </form>
  </section>
</template>
