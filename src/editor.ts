import { defineComponent, h, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { EditorView, lineNumbers, keymap, highlightActiveLine, highlightSpecialChars } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import {
  bracketMatching,
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
  HighlightStyle,
} from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { search, searchKeymap, openSearchPanel, highlightSelectionMatches } from '@codemirror/search'
import { json } from '@codemirror/lang-json'
import { tags } from '@lezer/highlight'

const lightColors = HighlightStyle.define([
  { tag: tags.propertyName, color: '#9a3412' },
  { tag: tags.string, color: '#047857' },
  { tag: tags.number, color: '#0369a1' },
  { tag: [tags.bool, tags.null], color: '#2563eb' },
  { tag: [tags.brace, tags.squareBracket], color: '#64748b' },
])
const darkColors = HighlightStyle.define([
  { tag: tags.propertyName, color: '#93c5fd' },
  { tag: tags.string, color: '#6ee7b7' },
  { tag: tags.number, color: '#fcd34d' },
  { tag: [tags.bool, tags.null], color: '#c4b5fd' },
  { tag: [tags.brace, tags.squareBracket], color: '#6b7280' },
])
const darkEditorTheme = EditorView.theme(
  {
    '&': { color: '#e5e7eb', backgroundColor: '#101218' },
    '.cm-content': { caretColor: '#818cf8' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#818cf8' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      { backgroundColor: 'rgba(99, 102, 241, 0.28)' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(99, 102, 241, 0.2)' },
    '.cm-matchingBracket': { backgroundColor: 'rgba(99, 102, 241, 0.25)', outline: '1px solid rgba(129, 140, 248, 0.5)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(251, 191, 36, 0.22)', outline: '1px solid rgba(251, 191, 36, 0.45)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(99, 102, 241, 0.4)' },
  },
  { dark: true },
)
const phrases = EditorState.phrases.of({
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部',
  replace: '替换',
  'replace all': '全部替换',
  'match case': '区分大小写',
  regexp: '正则',
  'by word': '全词',
  close: '关闭',
  'Fold line': '折叠',
  'Unfold line': '展开',
})
/** 使用编辑器的可视区域渲染和搜索；原文永远作为文本展示。 */
export const CodePane = defineComponent({
  props: {
    value: { type: String, required: true },
    readonly: Boolean,
    isJson: Boolean,
    wrap: Boolean,
    dark: Boolean,
  },
  emits: ['edit'],
  setup(props, { emit, expose }) {
    const root = ref<HTMLDivElement>()
    let cm: EditorView | undefined
    function mount() {
      cm?.destroy()
      const large = props.value.length > 1024 * 1024
      cm = new EditorView({
        parent: root.value!,
        doc: props.value,
        extensions: [
          phrases,
          lineNumbers(),
          highlightSpecialChars(),
          search({ top: true }),
          keymap.of([...searchKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          ...(props.dark ? [darkEditorTheme] : []),
          ...(large
            ? []
            : [
                highlightSelectionMatches(),
                bracketMatching(),
                ...(props.isJson
                  ? [json(), syntaxHighlighting(props.dark ? darkColors : lightColors), foldGutter()]
                  : []),
              ]),
          ...(props.wrap && !large ? [EditorView.lineWrapping] : []),
          ...(props.readonly
            ? [
                EditorState.readOnly.of(true),
                EditorView.editable.of(false),
                EditorView.contentAttributes.of({ tabindex: '0' }),
              ]
            : [
                history(),
                indentOnInput(),
                highlightActiveLine(),
                EditorView.updateListener.of((u) => {
                  if (u.docChanged) emit('edit', u.state.doc.toString())
                }),
              ]),
        ],
      })
    }
    onMounted(mount)
    onBeforeUnmount(() => cm?.destroy())
    watch(() => [props.wrap, props.isJson, props.readonly, props.dark], mount)
    watch(
      () => props.value,
      (v) => {
        if (!cm || cm.state.doc.toString() === v) return
        if (props.readonly) mount()
        else cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: v } })
      },
    )
    expose({
      find: () => {
        if (cm) openSearchPanel(cm)
      },
    })
    return () => h('div', { ref: root, class: 'code-pane' })
  },
})
