const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
import type { Answer, Piece } from '../core/git/conflicts'
const { readConflicts, joinConflicts, openConflicts } =
  require('../dist/core/git/conflicts.js') as typeof import('../core/git/conflicts')

test('parses merge, diff3, and zdiff3 conflicts with LF and CRLF', () => {
  const mergeText = 'top\n<<<<<<< HEAD\nours 1\nours 2\n=======\ntheirs 1\n>>>>>>> feature\nbottom\n'
  const pieces = readConflicts(mergeText)
  assert.ok(pieces)
  assert.equal(pieces.length, 3)
  assert.deepEqual(pieces[0], { kind: 'same', text: 'top\n' })
  assert.equal(pieces[1].kind, 'conflict')
  if (pieces[1].kind === 'conflict') {
    assert.equal(pieces[1].ours, 'ours 1\nours 2\n')
    assert.equal(pieces[1].base, undefined)
    assert.equal(pieces[1].theirs, 'theirs 1\n')
    assert.equal(pieces[1].oursName, 'HEAD')
    assert.equal(pieces[1].theirsName, 'feature')
  }
  assert.deepEqual(pieces[2], { kind: 'same', text: 'bottom\n' })
  assert.equal(joinConflicts(pieces, new Map()), mergeText)
  assert.equal(joinConflicts(pieces, new Map([[1, 'ours']])), 'top\nours 1\nours 2\nbottom\n')
  assert.equal(joinConflicts(pieces, new Map([[1, 'theirs']])), 'top\ntheirs 1\nbottom\n')
  assert.equal(joinConflicts(pieces, new Map([[1, 'both']])), 'top\nours 1\nours 2\ntheirs 1\nbottom\n')
  assert.equal(joinConflicts(pieces, new Map([[1, { text: 'custom\n' }]])), 'top\ncustom\nbottom\n')

  const diff3Crlf =
    'a\r\n<<<<<<< HEAD\r\nours\r\n||||||| merged common ancestors\r\nbase line\r\n=======\r\ntheirs\r\n>>>>>>> topic\r\nb\r\n'
  const diff3Pieces = readConflicts(diff3Crlf)
  assert.ok(diff3Pieces)
  assert.equal(diff3Pieces[1].kind, 'conflict')
  if (diff3Pieces[1].kind === 'conflict') {
    assert.equal(diff3Pieces[1].ours, 'ours\r\n')
    assert.equal(diff3Pieces[1].base, 'base line\r\n')
    assert.equal(diff3Pieces[1].theirs, 'theirs\r\n')
    assert.equal(diff3Pieces[1].oursName, 'HEAD')
    assert.equal(diff3Pieces[1].theirsName, 'topic')
  }
  assert.equal(joinConflicts(diff3Pieces, new Map()), diff3Crlf)
  assert.equal(joinConflicts(diff3Pieces, new Map([[1, 'both']])), 'a\r\nours\r\ntheirs\r\nb\r\n')

  // Bare ||||||| (zdiff3/merge-file without ancestor label).
  const bareBase = '<<<<<<< a\nx\n|||||||\norig\n=======\ny\n>>>>>>> b\n'
  const barePieces = readConflicts(bareBase)
  assert.ok(barePieces)
  assert.equal(barePieces.length, 1)
  assert.equal(barePieces[0].kind, 'conflict')
  if (barePieces[0].kind === 'conflict') assert.equal(barePieces[0].base, 'orig\n')
  assert.equal(joinConflicts(barePieces, new Map()), bareBase)
})

test('handles several conflicts, partial answers, empty sides, and missing final newline', () => {
  const text =
    '<<<<<<< HEAD\n=======\nadded\n>>>>>>> branch\nmiddle\n<<<<<<< HEAD\nkept\n=======\n>>>>>>> branch\nend'
  const pieces = readConflicts(text)
  assert.ok(pieces)
  assert.equal(pieces.length, 4)
  assert.equal(pieces[0].kind, 'conflict')
  assert.equal(pieces[2].kind, 'conflict')

  // Answering only the second conflict keeps the first conflict markers byte-for-byte.
  const partial = joinConflicts(pieces, new Map<number, Answer>([[2, 'both']]))
  assert.equal(partial, '<<<<<<< HEAD\n=======\nadded\n>>>>>>> branch\nmiddle\nkept\nend')

  // Empty sides produce no stray blank lines on ours, theirs, or both.
  assert.equal(
    joinConflicts(
      pieces,
      new Map<number, Answer>([
        [0, 'ours'],
        [2, 'theirs']
      ])
    ),
    'middle\nend'
  )
  assert.equal(
    joinConflicts(
      pieces,
      new Map<number, Answer>([
        [0, 'both'],
        [2, 'both']
      ])
    ),
    'added\nmiddle\nkept\nend'
  )

  // File ending on the closing marker without a trailing newline stays exact when unanswered.
  const noTail = 'pre\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> main'
  const noTailPieces = readConflicts(noTail)
  assert.ok(noTailPieces)
  assert.equal(joinConflicts(noTailPieces, new Map()), noTail)
})

test('adds file newline between ours and theirs in both only when ours lacks one', () => {
  const lfPieces: Piece[] = [
    { kind: 'same', text: 'head\n' },
    { kind: 'conflict', ours: 'a', theirs: 'b', oursName: 'HEAD', theirsName: 'main' }
  ]
  assert.equal(joinConflicts(lfPieces, new Map([[1, 'both']])), 'head\na\nb')

  const crlfPieces: Piece[] = [
    { kind: 'same', text: 'head\r\n' },
    { kind: 'conflict', ours: 'a', theirs: 'b', oursName: 'HEAD', theirsName: 'main' }
  ]
  assert.equal(joinConflicts(crlfPieces, new Map([[1, 'both']])), 'head\r\na\r\nb')

  const alreadyEnded: Piece[] = [
    { kind: 'conflict', ours: 'a\r\n', theirs: 'b\r\n', oursName: 'HEAD', theirsName: 'main' }
  ]
  assert.equal(joinConflicts(alreadyEnded, new Map([[0, 'both']])), 'a\r\nb\r\n')
})

test('treats plain ======= Markdown headings and non-7-char lines as ordinary text', () => {
  const md = [
    'Heading',
    '=======',
    '<<<<<<<< not a marker',
    '<<<<<<<no-space',
    '<<<<<<<',
    '========',
    '======= extra',
    '  <<<<<<< indented',
    '>>>>>>>no-space',
    '>>>>>>>',
    '>>>>>>>> eight',
    ''
  ].join('\n')
  const pieces = readConflicts(md)
  assert.ok(pieces)
  assert.deepEqual(pieces, [{ kind: 'same', text: md }])
  assert.equal(openConflicts(md), false)

  // Markdown heading alongside a real conflict.
  const mixed = 'Title\n=======\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> main\nSub\n=======\n'
  const mixedPieces = readConflicts(mixed)
  assert.ok(mixedPieces)
  assert.equal(mixedPieces.length, 3)
  assert.deepEqual(mixedPieces[0], { kind: 'same', text: 'Title\n=======\n' })
  assert.deepEqual(mixedPieces[2], { kind: 'same', text: 'Sub\n=======\n' })
  assert.equal(openConflicts(mixed), true)
  assert.equal(openConflicts(joinConflicts(mixedPieces, new Map([[1, 'ours']]))), false)
})

test('returns undefined for nested, missing, or out-of-order markers and openConflicts detects leftovers', () => {
  const invalid = [
    '<<<<<<< HEAD\na\n<<<<<<< inner\nb\n=======\nc\n>>>>>>> inner\n=======\nd\n>>>>>>> main\n',
    '<<<<<<< HEAD\na\n=======\nb\n',
    '<<<<<<< HEAD\na\n>>>>>>> main\n',
    'a\n>>>>>>> main\n',
    '||||||| base\na\n',
    '<<<<<<< HEAD\na\n=======\nb\n=======\nc\n>>>>>>> main\n',
    '<<<<<<< HEAD\na\n=======\nb\n||||||| base\nc\n>>>>>>> main\n',
    '<<<<<<< HEAD\na\n||||||| b1\nx\n||||||| b2\ny\n=======\nz\n>>>>>>> main\n'
  ]
  for (const text of invalid) {
    assert.equal(readConflicts(text), undefined, `expected undefined for ${JSON.stringify(text)}`)
    assert.equal(openConflicts(text), true, `expected openConflicts true for ${JSON.stringify(text)}`)
  }

  assert.deepEqual(readConflicts(''), [])
  assert.equal(openConflicts(''), false)
})
