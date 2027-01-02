// The page is complete without this file. It moves the example and answers the buttons.
const still = matchMedia('(prefers-reduced-motion: reduce)')

function press(buttons, chosen) {
  for (const button of buttons) button.setAttribute('aria-pressed', String(button === chosen))
}

// One piece of work passes through four steps.
const demo = document.querySelector('#demo')
const steps = [...demo.querySelectorAll('.steps [data-go]')]
const pause = demo.querySelector('[data-pause]')
const parts = [...demo.querySelectorAll('[data-at]')].map((part) => [part, part.dataset.at.split(' ')])
const length = 6500
let step = 1
let playing = !still.matches
let visible = false
let timer = 0

function show(next) {
  step = next
  demo.dataset.step = String(step)
  for (const [part, at] of parts) part.hidden = !at.includes(String(step))
  press(steps, steps[step - 1])
  const log = demo.querySelector('.log')
  log.scrollTop = log.scrollHeight
}
function run() {
  clearTimeout(timer)
  const moving = playing && visible && !document.hidden
  demo.classList.toggle('playing', moving)
  pause.setAttribute('aria-label', playing ? pause.dataset.stop : pause.dataset.play)
  pause.classList.toggle('stopped', !playing)
  if (moving)
    timer = setTimeout(() => {
      show((step % steps.length) + 1)
      run()
    }, length)
}
for (const button of steps)
  button.addEventListener('click', () => {
    playing = false
    show(Number(button.dataset.go))
    run()
  })
pause.hidden = false
pause.addEventListener('click', () => {
  playing = !playing
  run()
})
document.addEventListener('visibilitychange', run)
still.addEventListener('change', () => {
  if (still.matches) playing = false
  run()
})
new IntersectionObserver(
  ([entry]) => {
    if (visible === entry.isIntersecting) return
    visible = entry.isIntersecting
    run()
  },
  { threshold: 0.25 }
).observe(demo.querySelector('.window'))
show(1)

// What the agent may do at each level.
const gate = document.querySelector('.gate')
const levels = [...gate.querySelectorAll('button')]
for (const button of levels)
  button.addEventListener('click', () => {
    press(levels, button)
    const list = gate.querySelector('ul')
    for (const row of list.children) {
      const answer = row.dataset[button.dataset.level]
      const label = row.querySelector('b')
      if (label.className === answer) continue
      label.className = answer
      label.textContent = list.dataset[answer]
    }
  })

// What leaves the computer.
const border = document.querySelector('.border')
const modes = [...border.querySelectorAll('button')]
for (const button of modes)
  button.addEventListener('click', () => {
    press(modes, button)
    border.dataset.mode = button.dataset.mode
    for (const part of border.querySelectorAll('[data-for]'))
      part.hidden = part.dataset.for !== button.dataset.mode
  })

// Features, found by typing.
const palette = document.querySelector('.palette')
const rows = [...palette.querySelectorAll('li')]
palette.querySelector('.find').hidden = false
palette.querySelector('input').addEventListener('input', (event) => {
  const words = event.target.value.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean)
  for (const row of rows) {
    const text = row.textContent.normalize('NFKC').toLowerCase()
    row.hidden = !words.every((word) => text.includes(word))
  }
  palette.querySelector('.empty').hidden = rows.some((row) => !row.hidden)
})

const copy = document.querySelector('[data-copy]')
if (navigator.clipboard) {
  const label = copy.textContent
  copy.hidden = false
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copy.previousElementSibling.textContent)
      copy.textContent = copy.dataset.done
      setTimeout(() => (copy.textContent = label), 2000)
    } catch {
      getSelection().selectAllChildren(copy.previousElementSibling)
    }
  })
}
