const { test } = require('node:test') as typeof import('node:test'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { weightOf, siteOf, covers } =
  require('../dist/core/browser/consent.js') as typeof import('../core/browser/consent')
const { keyOf } = require('../dist/main/browser/hand.js') as typeof import('../main/browser/hand')
type Control = import('../core/browser/consent').Control

const control = (kind: string, name: string, more: Partial<Control> = {}): Control => ({
  ref: 1,
  kind,
  name,
  submits: false,
  search: false,
  writes: kind === 'field',
  secret: false,
  disabled: false,
  ...more
})
const press = (kind: string, name: string, more: Partial<Control> = {}) =>
  weightOf({ kind: 'press', control: control(kind, name, more) })

test('pressing what sends, buys or deletes is asked about in every language of the app', () => {
  for (const name of [
    'Buy now',
    'Send message',
    'Delete account',
    '注文を確定する',
    '送信',
    'カートを購入',
    '提交订单',
    '刪除',
    '결제하기',
    'Comprar ahora',
    'Enviar',
    'Supprimer le compte',
    'Réserver',
    'Jetzt kaufen',
    'Löschen',
    'Excluir conta'
  ])
    assert.equal(press('button', name), 'send', name)
  for (const name of [
    'Next',
    'Show more',
    '次へ',
    'メニュー',
    '더 보기',
    'Menü',
    'Close',
    'キャンセル',
    '取消'
  ])
    assert.equal(press('button', name), undefined, name)
})
test('a form is asked about whatever its button says, unless it only searches', () => {
  assert.equal(press('button', 'Go', { submits: true }), 'send')
  assert.equal(press('button', 'Search', { submits: true, search: true }), undefined)
  assert.equal(press('button', 'Send', { search: true }), undefined)
})
test('a link that leads to another page only shows something', () => {
  assert.equal(press('link', 'Order history', { href: 'https://shop.example.com/orders' }), undefined)
  assert.equal(press('link', 'Delete'), 'send')
})
test('Enter does what the control with the focus does', () => {
  const enter = (x?: Control) => weightOf({ kind: 'enter', control: x })
  assert.equal(enter(control('field', 'Message')), 'send')
  assert.equal(enter(control('field', 'Search', { search: true })), undefined)
  assert.equal(enter(control('button', 'Next')), undefined)
  assert.equal(enter(control('link', 'Hours', { href: 'https://shop.example.com/hours' })), undefined)
  assert.equal(enter(), 'send')
})
test('secrets, files and a yes to a question of the page are always asked about', () => {
  assert.equal(weightOf({ kind: 'fill', control: control('field', 'Password', { secret: true }) }), 'secret')
  assert.equal(weightOf({ kind: 'fill', control: control('field', 'Name') }), undefined)
  assert.equal(weightOf({ kind: 'attach' }), 'file')
  assert.equal(weightOf({ kind: 'press', control: control('button', 'Next'), agree: true }), 'send')
})
test('only pages of this computer are nobody else’s site', () => {
  assert.equal(siteOf('http://localhost:3000/a'), '')
  assert.equal(siteOf('http://127.0.0.1:3000/a'), '')
  assert.equal(siteOf('https://shop.example.com/a?b'), 'https://shop.example.com')
  // Another device at home belongs to somebody as well.
  assert.equal(siteOf('http://192.168.1.1/'), 'http://192.168.1.1')
  assert.equal(covers('act', 'look'), true)
  assert.equal(covers('look', 'act'), false)
  assert.equal(covers(undefined, 'look'), false)
})
test('keys are read the way people write them', () => {
  assert.deepEqual(keyOf('Enter'), { key: 'Enter', code: 'Enter', number: 13, text: '\r', held: 0 })
  assert.deepEqual(keyOf('shift+tab'), { key: 'Tab', code: 'Tab', number: 9, text: undefined, held: 8 })
  assert.deepEqual(keyOf('Control+a'), { key: 'a', code: 'KeyA', number: 65, text: undefined, held: 2 })
  assert.equal(keyOf('Hyper+x'), undefined)
  assert.equal(keyOf('F99'), undefined)
})
