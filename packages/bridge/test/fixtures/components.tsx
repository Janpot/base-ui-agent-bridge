import { Accordion } from "@base-ui/react/accordion"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Autocomplete } from "@base-ui/react/autocomplete"
import { Avatar } from "@base-ui/react/avatar"
import { Button } from "@base-ui/react/button"
import { Checkbox } from "@base-ui/react/checkbox"
import { CheckboxGroup } from "@base-ui/react/checkbox-group"
import { Collapsible } from "@base-ui/react/collapsible"
import { Combobox } from "@base-ui/react/combobox"
import { ContextMenu } from "@base-ui/react/context-menu"
import { Drawer } from "@base-ui/react/drawer"
import { Field } from "@base-ui/react/field"
import { Fieldset } from "@base-ui/react/fieldset"
import { Form } from "@base-ui/react/form"
import { Input } from "@base-ui/react/input"
import { Menu } from "@base-ui/react/menu"
import { Menubar } from "@base-ui/react/menubar"
import { Meter } from "@base-ui/react/meter"
import { NavigationMenu } from "@base-ui/react/navigation-menu"
import { NumberField } from "@base-ui/react/number-field"
import { OTPField } from "@base-ui/react/otp-field"
import { Popover } from "@base-ui/react/popover"
import { PreviewCard } from "@base-ui/react/preview-card"
import { Progress } from "@base-ui/react/progress"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { ScrollArea } from "@base-ui/react/scroll-area"
import { Select } from "@base-ui/react/select"
import { Separator } from "@base-ui/react/separator"
import { Slider } from "@base-ui/react/slider"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { Toast } from "@base-ui/react/toast"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { Toolbar } from "@base-ui/react/toolbar"
import { Tooltip } from "@base-ui/react/tooltip"
import type { ReactNode } from "react"
import { CountryOptions, countries } from "./popups"

const sized = { display: "inline-block", width: 18, height: 18, border: "1px solid" }
const popup = { minWidth: 140, padding: 8, background: "white" }
const modal = { ...popup, position: "fixed", left: 140, top: 90 } as const
const fruit = ["Apple", "Pear"]

type Callback = (value: unknown) => void

export const components = {
  accordion: (changed: Callback, label?: string) => <Accordion.Root aria-label={label} onValueChange={changed}>
    <Accordion.Item value="shipping"><Accordion.Header><Accordion.Trigger>Shipping</Accordion.Trigger></Accordion.Header>
      <Accordion.Panel>Ships on Monday</Accordion.Panel></Accordion.Item>
  </Accordion.Root>,
  autocomplete: (changed: Callback, opened: Callback) => <Autocomplete.Root items={fruit} onValueChange={changed} onOpenChange={opened}>
    <label htmlFor="fruit-search">Fruit search</label>
    <Autocomplete.InputGroup><Autocomplete.Input id="fruit-search" /><Autocomplete.Trigger aria-label="Suggestions">▾</Autocomplete.Trigger></Autocomplete.InputGroup>
    <Autocomplete.Portal><Autocomplete.Positioner><Autocomplete.Popup style={popup}>
      <Autocomplete.List>{(name: string) => <Autocomplete.Item key={name} value={name}>{name}</Autocomplete.Item>}</Autocomplete.List>
    </Autocomplete.Popup></Autocomplete.Positioner></Autocomplete.Portal>
  </Autocomplete.Root>,
  avatar: () => <Avatar.Root><Avatar.Image alt="Ada Lovelace" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" />
    <Avatar.Fallback>AL</Avatar.Fallback><span>Ada Lovelace</span></Avatar.Root>,
  button: (clicked: () => void) => <Button onClick={clicked}>Save</Button>,
  checkbox: (changed: Callback) => <label><Checkbox.Root style={sized} onCheckedChange={changed} /> Email receipt</label>,
  checkboxGroup: (changed: Callback, childChanged: Callback) => <CheckboxGroup aria-labelledby="notifications" defaultValue={[]} onValueChange={changed}>
    <span id="notifications">Notifications</span>
    <label><Checkbox.Root name="channels" value="email" style={sized} onCheckedChange={childChanged} /> Email</label>
    <label><Checkbox.Root name="channels" value="sms" style={sized} /> SMS</label>
  </CheckboxGroup>,
  collapsible: (changed: Callback) => <Collapsible.Root onOpenChange={changed}>
    <Collapsible.Trigger>More info</Collapsible.Trigger><Collapsible.Panel>Extra details</Collapsible.Panel>
  </Collapsible.Root>,
  combobox: (changed: Callback, opened: Callback) => <Combobox.Root items={fruit} onValueChange={changed} onOpenChange={opened}>
    <label htmlFor="fruit-choice">Fruit</label>
    <Combobox.InputGroup><Combobox.Input id="fruit-choice" /><Combobox.Trigger aria-label="Show fruits">▾</Combobox.Trigger></Combobox.InputGroup>
    <Combobox.Portal><Combobox.Positioner><Combobox.Popup style={popup}>
      <Combobox.List>{(name: string) => <Combobox.Item key={name} value={name}>{name}</Combobox.Item>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>,
  contextMenu: (clicked: () => void, opened: Callback) => <ContextMenu.Root onOpenChange={opened}>
    <ContextMenu.Trigger id="photo-actions">Photo actions</ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Positioner><ContextMenu.Popup style={popup}>
      <ContextMenu.Item onClick={clicked}>Copy photo</ContextMenu.Item>
    </ContextMenu.Popup></ContextMenu.Positioner></ContextMenu.Portal>
  </ContextMenu.Root>,
  drawer: (opened: Callback, closed: () => void) => <Drawer.Root onOpenChange={opened}>
    <Drawer.Trigger>Open filters</Drawer.Trigger><Drawer.Portal><Drawer.Backdrop style={{ position: "fixed", inset: 0 }} />
      <Drawer.Viewport style={{ position: "fixed", inset: 0 }}><Drawer.Popup style={modal}><Drawer.Title>Filters</Drawer.Title><Drawer.Content>
        <Drawer.Close onClick={closed}>Done</Drawer.Close>
      </Drawer.Content></Drawer.Popup></Drawer.Viewport></Drawer.Portal>
  </Drawer.Root>,
  field: (changed: Callback) => <Field.Root invalid>
    <Field.Label>Work email</Field.Label>
    <Field.Control type="email" defaultValue="ada@example.org" placeholder="name@example.org" required onValueChange={changed} />
    <Field.Description>Use your work address</Field.Description>
    <Field.Error match>Domain must be approved</Field.Error>
  </Field.Root>,
  fieldset: (changed: () => void, nativeLegend = false) => <Fieldset.Root onChange={changed}>
    <Fieldset.Legend render={nativeLegend ? <legend /> : undefined}>Shipping speed</Fieldset.Legend>
    <label><input type="radio" name="shipping" value="standard" defaultChecked /> Standard</label>
    <label><input type="radio" name="shipping" value="express" /> Express</label>
  </Fieldset.Root>,
  form: (submitted: Callback) => <Form aria-label="Subscribe" onFormSubmit={submitted}>
    <Field.Root name="email"><Field.Label>Email</Field.Label><Input type="email" defaultValue="ada@example.org" /></Field.Root>
    <Button type="submit">Subscribe</Button>
  </Form>,
  input: (changed: Callback) => <label>Nickname <Input defaultValue="Ada" onValueChange={changed} /></label>,
  menu: (clicked: () => void, opened: Callback) => <Menu.Root onOpenChange={opened}>
    <Menu.Trigger>File</Menu.Trigger><Menu.Portal><Menu.Positioner><Menu.Popup style={popup}>
      <Menu.Item onClick={clicked}>Rename</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal>
  </Menu.Root>,
  menubar: (clicked: () => void, opened: Callback) => <Menubar aria-label="Editor menu">
    {components.menu(clicked, opened)}
    <Menu.Root><Menu.Trigger>Edit</Menu.Trigger><Menu.Portal><Menu.Positioner><Menu.Popup style={popup}>
      <Menu.Item>Undo</Menu.Item>
    </Menu.Popup></Menu.Positioner></Menu.Portal></Menu.Root>
  </Menubar>,
  meter: () => <Meter.Root value={60}><Meter.Label>Storage used</Meter.Label><Meter.Value />
    <Meter.Track><Meter.Indicator /></Meter.Track></Meter.Root>,
  navigationMenu: (changed: Callback) => <NavigationMenu.Root<string> aria-label="Site navigation" onValueChange={changed}>
    <NavigationMenu.List style={{ display: "flex", gap: 240 }}><NavigationMenu.Item value="docs"><NavigationMenu.Trigger>Documentation</NavigationMenu.Trigger>
      <NavigationMenu.Content id="nav-content"><NavigationMenu.Link href="#reference">API reference</NavigationMenu.Link>
        <input aria-label="Search docs" />
      </NavigationMenu.Content>
    </NavigationMenu.Item><NavigationMenu.Item value="products"><NavigationMenu.Trigger>Products</NavigationMenu.Trigger>
      <NavigationMenu.Content><NavigationMenu.Link href="#guide">Product guide</NavigationMenu.Link></NavigationMenu.Content>
    </NavigationMenu.Item></NavigationMenu.List>
    <NavigationMenu.Portal><NavigationMenu.Positioner><NavigationMenu.Popup style={popup}>
      <NavigationMenu.Viewport />
    </NavigationMenu.Popup></NavigationMenu.Positioner></NavigationMenu.Portal>
  </NavigationMenu.Root>,
  numberField: (changed: Callback) => <NumberField.Root id="quantity" defaultValue={2} onValueChange={changed}>
    <label htmlFor="quantity">Quantity</label><NumberField.Group>
      <NumberField.Decrement aria-label="Decrease quantity">−</NumberField.Decrement><NumberField.Input />
      <NumberField.Increment aria-label="Increase quantity">+</NumberField.Increment>
    </NumberField.Group>
  </NumberField.Root>,
  otpField: (changed: Callback, completed: Callback) => <>
    <label htmlFor="verification-code">Verification code</label>
    <OTPField.Root id="verification-code" name="code" length={3} defaultValue="456" onValueChange={changed} onValueComplete={completed}>
      <OTPField.Input /><OTPField.Input spellCheck /><OTPField.Input />
    </OTPField.Root>
  </>,
  popover: (opened: Callback, closed: () => void) => <Popover.Root onOpenChange={opened}>
    <Popover.Trigger>Open sharing</Popover.Trigger><Popover.Portal><Popover.Positioner><Popover.Popup style={popup}>
      <Popover.Title>Sharing</Popover.Title><Popover.Description>Invite teammates</Popover.Description>
      <Popover.Close onClick={closed}>Done</Popover.Close>
    </Popover.Popup></Popover.Positioner></Popover.Portal>
  </Popover.Root>,
  previewCard: (opened: Callback) => <PreviewCard.Root onOpenChange={opened}>
    <PreviewCard.Trigger href="#ada-profile" delay={0} style={{ display: "inline-block", marginTop: 96 }}>Ada profile</PreviewCard.Trigger>
    <PreviewCard.Portal><PreviewCard.Positioner><PreviewCard.Popup id="profile-preview" style={popup}>Designer at Acme</PreviewCard.Popup></PreviewCard.Positioner></PreviewCard.Portal>
  </PreviewCard.Root>,
  progress: () => <Progress.Root value={25}><Progress.Label>Upload progress</Progress.Label><Progress.Value />
    <Progress.Track><Progress.Indicator /></Progress.Track></Progress.Root>,
  radio: (changed: () => void) => <label><Radio.Root value="weekly" style={sized} onClick={changed} /> Weekly</label>,
  radioGroup: (changed: Callback) => <RadioGroup<string> aria-label="Delivery speed" defaultValue="std" onValueChange={changed}>
    <label><Radio.Root value="std" style={sized} /> Standard</label>
    <label><Radio.Root value="exp" style={sized} /> Express</label>
  </RadioGroup>,
  scrollArea: (clicked: () => void) => <ScrollArea.Root aria-label="Activity log">
    <ScrollArea.Viewport style={{ height: 60, width: 220 }}><ScrollArea.Content>
      <Button onClick={clicked}>Refresh activity</Button><p>Monday</p><p>Tuesday</p>
    </ScrollArea.Content></ScrollArea.Viewport>
    <ScrollArea.Scrollbar><ScrollArea.Thumb /></ScrollArea.Scrollbar>
  </ScrollArea.Root>,
  selectMultiple: (changed: Callback, opened: Callback) => <Select.Root multiple items={countries} defaultValue={["us"]} onValueChange={changed} onOpenChange={opened}>
    <Select.Trigger aria-label="Countries"><Select.Value /></Select.Trigger><CountryOptions />
  </Select.Root>,
  separator: () => <><p>Account</p><Separator aria-label="Account divider" /><p>Billing</p></>,
  slider: (changed: Callback) => <Slider.Root defaultValue={20} onValueChange={changed}>
    <Slider.Label>Volume</Slider.Label><Slider.Value /><Slider.Control>
      <Slider.Track><Slider.Indicator /><Slider.Thumb /></Slider.Track>
    </Slider.Control>
  </Slider.Root>,
  switch: (changed: Callback) => <label><Switch.Root style={sized} onCheckedChange={changed} /> Live updates</label>,
  tabs: (changed: Callback) => <Tabs.Root defaultValue="account" onValueChange={changed}>
    <Tabs.List aria-label="Settings"><Tabs.Tab value="account">Account</Tabs.Tab><Tabs.Tab value="billing">Billing</Tabs.Tab></Tabs.List>
    <Tabs.Panel value="account">Account information</Tabs.Panel><Tabs.Panel value="billing">Billing information</Tabs.Panel>
  </Tabs.Root>,
  toggle: (changed: Callback) => <Toggle onPressedChange={changed}>Mute</Toggle>,
  toggleGroup: (changed: Callback, childChanged: Callback) => <ToggleGroup<string> aria-label="Text alignment" defaultValue={["left"]} onValueChange={changed}>
    <Toggle value="left">Align left</Toggle><Toggle value="right" onPressedChange={childChanged}>Align right</Toggle>
  </ToggleGroup>,
  toolbar: (clicked: () => void) => <Toolbar.Root aria-label="Editing tools">
    <Toolbar.Group><Toolbar.Button onClick={clicked}>Copy</Toolbar.Button><Toolbar.Button>Paste</Toolbar.Button></Toolbar.Group>
  </Toolbar.Root>,
  tooltip: (opened: Callback, clicked: () => void) => <Tooltip.Provider><Tooltip.Root onOpenChange={opened}>
    <Tooltip.Trigger delay={0} style={{ marginTop: 96 }} onClick={clicked}>Copy link</Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Positioner><Tooltip.Popup id="copy-tooltip" style={popup}>Copy this page URL</Tooltip.Popup></Tooltip.Positioner></Tooltip.Portal>
  </Tooltip.Root></Tooltip.Provider>,
} satisfies Record<string, (...args: never[]) => ReactNode>

export function Warning({ opened, closed }: { opened: Callback; closed: () => void }) {
  return <AlertDialog.Root onOpenChange={opened}>
    <AlertDialog.Trigger>Open warning</AlertDialog.Trigger><AlertDialog.Portal>
      <AlertDialog.Popup style={modal}><AlertDialog.Title>Warning</AlertDialog.Title>
        <AlertDialog.Description>This cannot be undone</AlertDialog.Description>
        <AlertDialog.Close onClick={closed}>Cancel</AlertDialog.Close>
      </AlertDialog.Popup>
    </AlertDialog.Portal>
  </AlertDialog.Root>
}

export function Notifications({ priority, closed }: { priority: "high" | "low"; closed: () => void }) {
  return <Toast.Provider timeout={0}><ToastExample priority={priority} closed={closed} /></Toast.Provider>
}

function ToastExample({ priority, closed }: { priority: "high" | "low"; closed: () => void }) {
  const { toasts, add } = Toast.useToastManager()
  return <>
    <Button onClick={() => add({ title: "Saved", description: "Changes are ready", priority, onClose: closed })}>Show notice</Button>
    <Toast.Portal><Toast.Viewport>
      {toasts.map(toast => <Toast.Root key={toast.id} toast={toast}>
        <Toast.Content><Toast.Title /><Toast.Description /><Toast.Close aria-label="Dismiss notice">×</Toast.Close></Toast.Content>
      </Toast.Root>)}
    </Toast.Viewport></Toast.Portal>
  </>
}
