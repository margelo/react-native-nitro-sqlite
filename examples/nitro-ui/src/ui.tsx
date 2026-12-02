import { ExampleTools } from 'app-exampletools'
import { Platform } from 'nitro-ui-core'
import {
  Children,
  useLayoutEffect,
  useRef,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  createListDataSource,
  List,
  useSafeAreaInsets,
  Text,
  TextInput,
  View,
  type TextInputRef,
  type ViewProps,
} from 'nitro-ui-renderer'
import { useTapGesture } from './useTapGesture'

export const colors = {
  background: '#f2f2f2',
  surface: '#ffffff',
  ink: '#111827',
  muted: '#666666',
  accent: '#1769aa',
  border: '#d1d5db',
  error: '#b91c1c',
}

const pageSource = createListDataSource<{ body: null }>()
pageSource.replaceData([{ type: 'body', key: 'body', data: null }])

/** Scrollable screen content below the app's persistent navigation header. */
export function Page({
  children,
  padding = 20,
  gap = 12,
  contentLayout,
}: {
  children: ReactNode
  padding?: number
  gap?: number
  contentLayout?: ViewProps['layout']
}) {
  const safeArea = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const body = (
    <View layout={{ padding, gap, paddingBottom: 40, ...contentLayout }}>
      {children}
    </View>
  )

  // The native list measures the full body again when controls expand or results arrive.
  return (
    <List
      dataSource={pageSource}
      renderers={{ body: () => body }}
      layout={{
        marginBottom: keyboardInset > 0 ? keyboardInset + safeArea.bottom : 0,
      }}
      contentPadding={
        Platform.OS === 'ios'
          ? { ...safeArea, bottom: keyboardInset > 0 ? 0 : safeArea.bottom }
          : undefined
      }
      style={{ background: colors.background }}
    />
  )
}

/** A native tap target with a visible disabled state. */
export function Button({
  title,
  onPress,
  disabled = false,
  variant = 'primary',
  layout,
  style,
  fontSize = 14,
}: {
  title: string
  onPress: () => void
  disabled?: boolean
  variant?: 'primary' | 'secondary' | 'danger' | 'link'
  layout?: ViewProps['layout']
  style?: ViewProps['style']
  fontSize?: number
}) {
  const gestures = useTapGesture(onPress, disabled)
  const background =
    variant === 'link'
      ? 'transparent'
      : variant === 'secondary'
        ? '#e5e7eb'
        : variant === 'danger'
          ? colors.error
          : colors.accent
  return (
    <View
      gestureRecognizers={gestures}
      isUserInteractionEnabled={!disabled}
      layout={{
        paddingVertical: 10,
        justifyContent: 'center',
        minHeight: variant === 'link' ? 44 : undefined,
        alignItems: variant === 'link' ? 'flex-start' : 'center',
        paddingHorizontal: variant === 'link' ? 0 : 14,
        ...layout,
      }}
      style={{
        background,
        cornerRadius: 6,
        opacity: disabled ? 0.5 : 1,
        ...style,
      }}
    >
      <Text
        color={
          variant === 'link'
            ? '#1d4ed8'
            : variant === 'secondary'
              ? colors.ink
              : '#ffffff'
        }
        fontSize={variant === 'link' ? 15 : fontSize}
        fontWeight={variant === 'link' ? 'regular' : 'semibold'}
      >
        {title}
      </Text>
    </View>
  )
}

/** Readable body text. */
export function Body({ children }: { children: ReactNode }) {
  return (
    <Text
      color={colors.ink}
      fontSize={15}
      lineHeight={21}
    >
      {textContent(children)}
    </Text>
  )
}

/** Compact diagnostic text. Use the adjacent copy controls to copy results. */
export function Mono({ children }: { children: ReactNode }) {
  return (
    <Text
      color="#555555"
      fontSize={12}
      lineHeight={17}
    >
      {textContent(children)}
    </Text>
  )
}

/** A controlled native input that also reflects programmatic query changes. */
export function TextField({
  value,
  onChangeText,
  placeholder,
  multiline = false,
  autoFocus = false,
  editable = true,
  layout,
  style,
  textLayout,
}: {
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  multiline?: boolean
  autoFocus?: boolean
  editable?: boolean
  layout?: ViewProps['layout']
  style?: ViewProps['style']
  textLayout?: ViewProps['layout']
}) {
  const input = useRef<TextInputRef | null>(null)
  useLayoutEffect(() => {
    input.current?.setText(value)
  }, [value])
  useLayoutEffect(() => {
    if (!editable) input.current?.blur()
    else if (autoFocus) input.current?.focus()
  }, [autoFocus, editable])
  return (
    <View
      isUserInteractionEnabled={editable}
      layout={{ borderWidth: 1, padding: 12, ...layout }}
      style={{
        background: colors.surface,
        borderColor: colors.border,
        cornerRadius: 8,
        ...style,
      }}
    >
      <TextInput
        ref={input}
        defaultValue={value}
        placeholder={placeholder}
        multiline={multiline}
        onBeforeTextChange={(edit) =>
          editable ? edit.proposedText : edit.text
        }
        onTextChanged={(change) => {
          if (editable) onChangeText(change.text)
        }}
        layout={{ height: multiline ? 120 : 48, ...textLayout }}
      />
    </View>
  )
}

/** Displays progress, success, or an actionable failure. */
export function Status({
  message,
  kind = 'info',
}: {
  message: string
  kind?: 'info' | 'success' | 'error'
}) {
  return (
    <View
      layout={{ padding: 12 }}
      style={{
        background:
          kind === 'error'
            ? '#fbe9e9'
            : kind === 'success'
              ? '#e3f3ec'
              : '#e8edf3',
        cornerRadius: 10,
      }}
    >
      <Text
        fontSize={14}
        color={kind === 'error' ? colors.error : colors.ink}
      >
        {message}
      </Text>
    </View>
  )
}

function textContent(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number')
        return String(child)
      throw new Error('Body and Mono accept text content only')
    })
    .join('')
}

function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    const tools = new ExampleTools()
    let isActive = true
    tools.observeKeyboardInset((nextInset) => {
      if (isActive) setInset(nextInset)
    })
    return () => {
      isActive = false
      tools.stopObservingKeyboardInset()
    }
  }, [])
  return inset
}
