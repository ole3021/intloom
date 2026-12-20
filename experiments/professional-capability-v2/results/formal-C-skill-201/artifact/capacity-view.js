// The text and data attributes use exact decimals. Bar widths use numeric ratios.
export function renderCapacity(root, { people, load, loadText, capacity }) {
  const byId = id => root.getElementById(id)
  Object.assign(byId('team-capacity').dataset, { load: loadText, capacity })
  byId('team-load').textContent = loadText
  const percent = load / capacity * 100
  byId('utilization').textContent = Math.round(percent) + '%'
  byId('ruler-fill').style.width = Math.min(100, percent) + '%'

  const template = byId('person-template').content.firstElementChild
  const cards = people.map(person => {
    const { name, capacity, load, loadText, balanceLabel, overloaded } = person
    const card = template.cloneNode(true)
    Object.assign(card.dataset, { testid: 'capacity-' + name, person: name, capacity, load: loadText, overloaded })
    card.querySelector('h3').textContent = name
    card.querySelector('.avatar').textContent = name[0]
    card.querySelector('.person-load').textContent = loadText
    card.querySelector('.person-limit').textContent = ' / ' + capacity + ' h'
    card.querySelector('.load-track > div').style.width = Math.min(100, load / capacity * 100) + '%'
    card.querySelector('.balance').textContent = balanceLabel
    return card
  })
  byId('people').replaceChildren(...cards)
}
