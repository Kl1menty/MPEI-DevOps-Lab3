const layoutKey = 'moscow-hours.chalk-layout.v1'

export const chalkCharacters = [
  { id: 'frog', name: 'Чуни', x: 16, y: 58, size: 29, angle: -12, opacity: 55 },
  { id: 'egg', name: 'Летописный Артём', x: 31, y: 20, size: 10, angle: 15, opacity: 45 },
  { id: 'slug', name: 'Удивлённый слизень', x: 45, y: 86, size: 20, angle: -17, opacity: 47 },
  { id: 'fish', name: 'Дон Окунь', x: 76, y: 67, size: 29, angle: 12, opacity: 75 },
  { id: 'cat', name: 'Шпендель', x: 90, y: 23, size: 18, angle: -9, opacity: 42 },
]

export function clampChalk(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

export function newChalkLayout() {
  return chalkCharacters.map(character => ({ ...character }))
}

export function readChalkLayout() {
  const layout = newChalkLayout()

  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey))
    if (!Array.isArray(saved)) return layout

    for (const character of layout) {
      const position = saved.find(entry => entry?.id === character.id)
      if (!position) continue

      const bounds = { x: [0, 100], y: [0, 100], size: [10, 55], angle: [-180, 180], opacity: [10, 100] }
      for (const [property, [min, max]] of Object.entries(bounds)) {
        if (Number.isFinite(position[property])) character[property] = clampChalk(position[property], min, max)
      }
    }
  } catch {
    // The preview still works in browsers that restrict storage for local HTML files.
  }

  return layout
}

export function saveChalkLayout(layout) {
  try {
    localStorage.setItem(layoutKey, JSON.stringify(layout))
    return true
  } catch {
    return false
  }
}
