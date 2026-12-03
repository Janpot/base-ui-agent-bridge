// The UI SDK settings screen (../react-ui-sdk.tsx) built from the same options
// as ./screen.tsx, so each Base UI screen here has a UI SDK twin with the same
// change, task and saved settings. With no options it renders the original.
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion"
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog"
import { Button } from "@ui-sdk/react/button"
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox"
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible"
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
} from "@ui-sdk/react/combobox"
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { Input } from "@ui-sdk/react/input"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@ui-sdk/react/menu"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle"
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar"
import * as React from "react"
import { createRoot } from "react-dom/client"
import {
  channels,
  initialSettings,
  type Member,
  save,
  type Settings,
  visibilities,
} from "../../settings"
import type { Options } from "./screen"

const pageSize = 8
const roles = [
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
]
const roleDescriptions: Record<string, string> = {
  admin: "Can change settings and manage members.",
  member: "Can view and contribute to the project.",
}
const visibilityDescriptions: Record<string, string> = {
  private: "Only project members can see it.",
  internal: "Everyone in your organization can see it.",
  public: "Anyone on the internet can see it.",
}
const areas = [
  { value: "general", label: "General" },
  { value: "members", label: "Members" },
  { value: "notifications", label: "Notifications" },
]
// Every notification any channel has, once, for the table's rows.
const events = channels
  .flatMap((channel) => channel.notifications)
  .filter((item, index, all) => all.findIndex((other) => other.value === item.value) === index)

// A fixed prefix for the ids that tie labels to controls, not React.useId, which
// would shift the ids UI SDK's own components generate on the other screens.
const uid = "settings"

const areaFromHash = () =>
  areas.find((area) => `#${area.value}` === location.hash)?.value ?? "general"

function Screen({
  name = "field",
  visibility = "select",
  role = "menu",
  remove = "dialog",
  confirm = "Remove",
  sections = "accordion",
  notification = "switch",
  paginate = false,
  nav = "tabs",
}: Options) {
  const [settings, setSettings] = React.useState(initialSettings)
  // The members the alert dialog asks to remove; none while it is closed.
  const [removing, setRemoving] = React.useState<Member[]>([])
  const [typed, setTyped] = React.useState("")
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [renaming, setRenaming] = React.useState<string | null>(null)
  const [selected, setSelected] = React.useState<string[]>([])
  const [detail, setDetail] = React.useState<Member | null>(null)
  const [draftRole, setDraftRole] = React.useState("member")
  const [area, setArea] = React.useState(areaFromHash)
  const update = (patch: Partial<Settings>) =>
    setSettings((current) => ({ ...current, ...patch }))
  const setRole = (id: string, value: string) =>
    update({
      members: settings.members.map((member) =>
        member.id === id ? { ...member, role: value } : member
      ),
    })
  const removeMembers = (ids: string[]) =>
    update({ members: settings.members.filter((member) => !ids.includes(member.id)) })
  const askRemove = (members: Member[]) => {
    setTyped("")
    setRemoving(members)
  }

  React.useEffect(() => {
    if (nav !== "sidebar") {
      return undefined
    }
    const onHashChange = () => setArea(areaFromHash())
    window.addEventListener("hashchange", onHashChange)
    return () => window.removeEventListener("hashchange", onHashChange)
  }, [nav])

  const found = settings.members.filter((member) =>
    member.name.toLowerCase().includes(query.trim().toLowerCase())
  )
  const pages = Math.max(1, Math.ceil(found.length / pageSize))
  const shown = paginate ? found.slice(page * pageSize, page * pageSize + pageSize) : found
  const admins = settings.members.filter((member) => member.role === "admin").map((member) => member.id)
  const nameOf = (id: string) => settings.members.find((member) => member.id === id)?.name ?? id

  const hasMenu = role === "menu" || role === "submenu" || remove === "dialog" || remove === "typed"
  const alertDialog = remove === "dialog" || remove === "button" || remove === "typed" || remove === "bulk"
  const table = role === "bulk" || remove === "bulk"
  const detailDialog = role === "detail" || remove === "detail"
  const selectedMembers = settings.members.filter((member) => selected.includes(member.id))

  function rowMenu(member: Member) {
    return (
      <Menu
        onAction={(action) =>
          action === "remove"
            ? askRemove([member])
            : action === "role"
              ? setRole(member.id, member.role === "admin" ? "member" : "admin")
              : undefined
        }
      >
        <MenuTrigger className="button" aria-label={`Actions for ${member.name}`}>
          ⋯
        </MenuTrigger>
        <MenuContent className="popup">
          {role === "menu" && (
            <MenuItem value="role" className="item">
              {member.role === "admin" ? "Make member" : "Make admin"}
            </MenuItem>
          )}
          {role === "submenu" && (
            <MenuSub>
              <MenuSubTrigger className="item">Change role</MenuSubTrigger>
              <MenuSubContent className="popup">
                <MenuRadioGroup value={member.role} onValueChange={(value) => setRole(member.id, value as string)}>
                  {roles.map((item) => (
                    <MenuRadioItem key={item.value} value={item.value} className="item">
                      {item.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuSubContent>
            </MenuSub>
          )}
          {(remove === "dialog" || remove === "typed") && (
            <MenuItem value="remove" className="item">
              Remove
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
    )
  }

  function roleSelect(member: Member) {
    return (
      <Select items={roles} value={member.role} onValueChange={(value) => setRole(member.id, value as string)}>
        <SelectTrigger className="trigger" aria-label="Role">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="popup">
          {roles.map((item) => (
            <SelectItem key={item.value} value={item.value} className="item">
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  function removePopover(member: Member) {
    return (
      <Popover>
        <PopoverTrigger className="button">Remove</PopoverTrigger>
        <PopoverContent className="dialog">
          <PopoverTitle>Remove {member.name}?</PopoverTitle>
          <PopoverDescription>They lose access to this project right away.</PopoverDescription>
          <div className="row">
            <PopoverClose className="button">Cancel</PopoverClose>
            <PopoverClose className="button" onClick={() => removeMembers([member.id])}>
              Remove
            </PopoverClose>
          </div>
        </PopoverContent>
      </Popover>
    )
  }

  // The member's name, which opens the member's dialog when it has one.
  function memberName(member: Member) {
    if (!detailDialog) {
      return member.name
    }
    return (
      <Button
        className="link"
        aria-haspopup="dialog"
        onClick={() => {
          setDraftRole(member.role)
          setDetail(member)
        }}
      >
        {member.name}
      </Button>
    )
  }

  function memberRole(member: Member) {
    return role === "select" ? roleSelect(member) : <span>{member.role === "admin" ? "Admin" : "Member"}</span>
  }

  function rowActions(member: Member) {
    return (
      <>
        {hasMenu && rowMenu(member)}
        {remove === "button" && (
          <Button className="button" onClick={() => askRemove([member])}>
            Remove
          </Button>
        )}
        {remove === "popover" && removePopover(member)}
      </>
    )
  }

  function membersTable() {
    const allShown = shown.length > 0 && shown.every((member) => selected.includes(member.id))
    const someShown = shown.some((member) => selected.includes(member.id))
    const actions = hasMenu || remove === "button" || remove === "popover"
    const none = selected.length === 0
    const setSelectedRole = (value: string) => {
      update({
        members: settings.members.map((member) =>
          selected.includes(member.id) ? { ...member, role: value } : member
        ),
      })
      setSelected([])
    }
    return (
      <>
        <Toolbar className="row" aria-label="Selected members">
          <span>{selected.length} selected</span>
          {role === "bulk" && (
            <>
              <ToolbarButton className="button" disabled={none} onClick={() => setSelectedRole("admin")}>
                Make admin
              </ToolbarButton>
              <ToolbarButton className="button" disabled={none} onClick={() => setSelectedRole("member")}>
                Make member
              </ToolbarButton>
            </>
          )}
          {remove === "bulk" && (
            <ToolbarButton className="button" disabled={none} onClick={() => askRemove(selectedMembers)}>
              Remove
            </ToolbarButton>
          )}
        </Toolbar>
        <table className="table" aria-label="Members">
          <thead>
            <tr>
              <th scope="col">
                <Checkbox
                  className="checkbox"
                  aria-label="Select all members"
                  checked={allShown ? true : someShown ? "indeterminate" : false}
                  onCheckedChange={(on) => {
                    const ids = shown.map((member) => member.id)
                    setSelected((current) =>
                      on === true ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id))
                    )
                  }}
                >
                  <CheckboxIndicator className="checkbox-indicator">✓</CheckboxIndicator>
                </Checkbox>
              </th>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
              {actions && <th scope="col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((member) => (
              <tr key={member.id}>
                <td>
                  <Checkbox
                    className="checkbox"
                    aria-label={`Select ${member.name}`}
                    checked={selected.includes(member.id)}
                    onCheckedChange={(on) =>
                      setSelected((current) =>
                        on === true ? [...current, member.id] : current.filter((id) => id !== member.id)
                      )
                    }
                  >
                    <CheckboxIndicator className="checkbox-indicator">✓</CheckboxIndicator>
                  </Checkbox>
                </td>
                <th scope="row">{memberName(member)}</th>
                <td>{memberRole(member)}</td>
                {actions && <td>{rowActions(member)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </>
    )
  }

  function confirmDialog() {
    const many = removing.length > 1
    const one = removing.length === 1 ? removing[0] : null
    const ready = remove !== "typed" || (one !== null && typed.trim() === one.name)
    return (
      <AlertDialog open={removing.length > 0} onOpenChange={(open) => !open && setRemoving([])}>
        <AlertDialogBackdrop className="backdrop" />
        <AlertDialogContent className="dialog">
          <AlertDialogTitle>Remove {many ? `${removing.length} members` : removing[0]?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {many ? `${removing.map((member) => member.name).join(", ")} lose access` : "They lose access"} to this
            project right away.
          </AlertDialogDescription>
          {remove === "typed" && one && (
            <Field className="field">
              <FieldLabel>To confirm, type “{one.name}”</FieldLabel>
              <Input autoComplete="off" value={typed} onValueChange={setTyped} />
            </Field>
          )}
          <div className="row">
            <AlertDialogClose className="button">Cancel</AlertDialogClose>
            <AlertDialogClose
              className="button"
              disabled={!ready}
              onClick={() => {
                removeMembers(removing.map((member) => member.id))
                setSelected([])
                setDetail(null)
              }}
            >
              {confirm}
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    )
  }

  function memberDialog() {
    const roleLabelId = `${uid}-role`
    return (
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogBackdrop className="backdrop" />
        <DialogContent className="dialog">
          <DialogTitle>{detail?.name}</DialogTitle>
          <DialogDescription>Member of this project.</DialogDescription>
          {role === "detail" && (
            <div className="field">
              <span id={roleLabelId} className="label">
                Role
              </span>
              <RadioGroup
                className="field"
                aria-labelledby={roleLabelId}
                value={draftRole}
                onValueChange={(value) => setDraftRole(value ?? "member")}
              >
                {roles.map((item) => (
                  <div key={item.value}>
                    <label className="choice">
                      <Radio className="radio" value={item.value} aria-describedby={`${uid}-role-${item.value}`}>
                        <RadioIndicator className="radio-indicator" />
                      </Radio>
                      {item.label}
                    </label>
                    <div id={`${uid}-role-${item.value}`} className="hint">
                      {roleDescriptions[item.value]}
                    </div>
                  </div>
                ))}
              </RadioGroup>
            </div>
          )}
          {remove === "detail" && detail && (
            <Button className="button" onClick={() => askRemove([detail])}>
              Remove from project
            </Button>
          )}
          <div className="row">
            <DialogClose className="button">{role === "detail" ? "Cancel" : "Close"}</DialogClose>
            {role === "detail" && (
              <Button
                className="button"
                onClick={() => {
                  if (detail) {
                    setRole(detail.id, draftRole)
                  }
                  setDetail(null)
                }}
              >
                Update member
              </Button>
            )}
          </div>
          {/* Inside the member's dialog, so its alert dialog nests in it. */}
          {remove === "detail" && confirmDialog()}
        </DialogContent>
      </Dialog>
    )
  }

  function notifications(channel: (typeof channels)[number]) {
    const values = settings[channel.value]
    const setAll = (on: string[]) =>
      update({
        [channel.value]: Object.fromEntries(
          channel.notifications.map((item) => [item.value, on.includes(item.value)])
        ),
      })
    const onKeys = channel.notifications.filter((item) => values[item.value]).map((item) => item.value)
    if (notification === "toggle") {
      return (
        <ToggleGroup
          className="row"
          aria-label={`${channel.label} notifications`}
          multiple
          value={onKeys}
          onValueChange={(on) => setAll(on as string[])}
        >
          {channel.notifications.map((item) => (
            <Toggle key={item.value} value={item.value} className="button">
              {item.label}
            </Toggle>
          ))}
        </ToggleGroup>
      )
    }
    if (notification === "select") {
      return (
        <Select multiple items={channel.notifications} value={onKeys} onValueChange={(on) => setAll(on as string[])}>
          <div className="field">
            <SelectLabel>{channel.label} notifications</SelectLabel>
            <SelectTrigger className="trigger">
              <SelectValue>{(state) => (state.labels.length > 0 ? state.labels.join(", ") : "None")}</SelectValue>
            </SelectTrigger>
          </div>
          <SelectContent className="popup">
            {channel.notifications.map((item) => (
              <SelectItem key={item.value} value={item.value} className="item row">
                <SelectItemIndicator className="indicator">✓</SelectItemIndicator>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }
    return channel.notifications.map((item) => (
      <label key={item.value} className="choice">
        <Switch
          className="switch"
          checked={values[item.value]}
          onCheckedChange={(on) => update({ [channel.value]: { ...values, [item.value]: on } })}
        >
          <SwitchThumb className="switch-thumb" />
        </Switch>
        {item.label}
      </label>
    ))
  }

  function notificationTable() {
    const headerId = (key: string) => `${uid}-header-${key}`
    return (
      <table className="table" aria-label="Notifications">
        <thead>
          <tr>
            <th scope="col">Notify me about</th>
            {channels.map((channel) => (
              <th key={channel.value} id={headerId(channel.value)} scope="col">
                {channel.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.value}>
              <th id={headerId(`event-${event.value}`)} scope="row">
                {event.label}
              </th>
              {channels.map((channel) => (
                <td key={channel.value}>
                  {channel.notifications.some((item) => item.value === event.value) ? (
                    <Checkbox
                      className="checkbox"
                      aria-labelledby={`${headerId(`event-${event.value}`)} ${headerId(channel.value)}`}
                      checked={settings[channel.value][event.value]}
                      onCheckedChange={(on) =>
                        update({ [channel.value]: { ...settings[channel.value], [event.value]: on === true } })
                      }
                    >
                      <CheckboxIndicator className="checkbox-indicator">✓</CheckboxIndicator>
                    </Checkbox>
                  ) : (
                    <span className="hint">Not available</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  const general = (
    <>
      {name === "inline" && renaming === null && (
        <div className="field">
          <span className="label">Project name</span>
          <div className="row">
            <span>{settings.name}</span>
            <Button className="button" onClick={() => setRenaming(settings.name)}>
              Rename project
            </Button>
          </div>
        </div>
      )}
      {name === "inline" && renaming !== null && (
        <form
          className="field"
          onSubmit={(event) => {
            event.preventDefault()
            update({ name: renaming })
            setRenaming(null)
          }}
        >
          <Field className="field">
            <FieldLabel>Project name</FieldLabel>
            <Input
              autoFocus
              value={renaming}
              onValueChange={setRenaming}
              onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
            />
          </Field>
          <div className="row">
            <Button className="button" type="submit">
              Rename
            </Button>
            <Button className="button" onClick={() => setRenaming(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {name === "field" && (
        <Field className="field">
          <FieldLabel>Project name</FieldLabel>
          <Input value={settings.name} onValueChange={(value) => update({ name: value })} />
        </Field>
      )}
      {visibility === "radio" ? (
        <div className="field">
          <span id={`${uid}-visibility`} className="label">
            Visibility
          </span>
          <RadioGroup
            className="field"
            aria-labelledby={`${uid}-visibility`}
            value={settings.visibility}
            onValueChange={(value) => value !== null && update({ visibility: value })}
          >
            {visibilities.map((item) => (
              <div key={item.value}>
                <label className="choice">
                  <Radio className="radio" value={item.value} aria-describedby={`${uid}-visibility-${item.value}`}>
                    <RadioIndicator className="radio-indicator" />
                  </Radio>
                  {item.label}
                </label>
                <div id={`${uid}-visibility-${item.value}`} className="hint">
                  {visibilityDescriptions[item.value]}
                </div>
              </div>
            ))}
          </RadioGroup>
        </div>
      ) : (
        <Select
          items={visibilities}
          value={settings.visibility}
          onValueChange={(value) => update({ visibility: value as string })}
        >
          <div className="field">
            <SelectLabel>Visibility</SelectLabel>
            <SelectTrigger className="trigger">
              <SelectValue />
            </SelectTrigger>
          </div>
          <SelectContent className="popup">
            {visibilities.map((item) => (
              <SelectItem key={item.value} value={item.value} className="item">
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </>
  )

  const members = (
    <>
      {role === "combobox" && (
        <Combobox
          multiple
          value={admins}
          itemToLabel={nameOf}
          onValueChange={(ids) =>
            update({
              members: settings.members.map((member) => ({
                ...member,
                role: (ids as string[]).includes(member.id) ? "admin" : "member",
              })),
            })
          }
        >
          <div className="field">
            <ComboboxLabel>Admins</ComboboxLabel>
            <ComboboxChips className="trigger row">
              <ComboboxValue>
                {(state) =>
                  (state.value as string[]).map((id, index) => (
                    <ComboboxChip key={id} value={id} className="row">
                      {state.labels[index]}
                      <ComboboxChipRemove aria-label={`Remove ${state.labels[index]} from admins`}>
                        ×
                      </ComboboxChipRemove>
                    </ComboboxChip>
                  ))
                }
              </ComboboxValue>
              <ComboboxInput placeholder="Add an admin" />
            </ComboboxChips>
          </div>
          <ComboboxContent className="popup">
            <ComboboxEmpty>No members found.</ComboboxEmpty>
            <ComboboxList>
              {settings.members.map((member) => (
                <ComboboxItem key={member.id} value={member.id} label={member.name} className="item">
                  {member.name}
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      )}
      {paginate && (
        <Field className="field">
          <FieldLabel>Search members</FieldLabel>
          <Input
            value={query}
            onValueChange={(value) => {
              setQuery(value)
              setPage(0)
            }}
          />
        </Field>
      )}
      {table ? (
        membersTable()
      ) : (
        <ul className="members">
          {shown.map((member) => (
            <li key={member.id} className="row">
              <span className="name">{memberName(member)}</span>
              {memberRole(member)}
              {rowActions(member)}
            </li>
          ))}
        </ul>
      )}
      {paginate && (
        <div className="row">
          <Button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {Math.min(page, pages - 1) + 1} of {pages}
          </span>
          <Button className="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </>
  )

  let notificationSettings: React.ReactNode
  if (notification === "matrix") {
    notificationSettings = notificationTable()
  } else if (sections === "accordion") {
    notificationSettings = (
      <Accordion>
        {channels.map((channel) => (
          <AccordionItem key={channel.value} value={channel.value}>
            <AccordionHeader>
              <AccordionTrigger className="button">{channel.label}</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel className="screen">{notifications(channel)}</AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>
    )
  } else {
    notificationSettings = channels.map((channel) => (
      <Collapsible key={channel.value}>
        <h3>
          <CollapsibleTrigger className="button">{channel.label}</CollapsibleTrigger>
        </h3>
        <CollapsiblePanel className="screen">{notifications(channel)}</CollapsiblePanel>
      </Collapsible>
    ))
  }

  const content: Record<string, React.ReactNode> = {
    general,
    members,
    notifications: notificationSettings,
  }
  const current = areas.find((item) => item.value === area) ?? areas[0]

  return (
    <main className="screen">
      <h1>Project settings</h1>
      {nav === "sidebar" ? (
        <div className="layout">
          <nav aria-label="Settings">
            <ul className="nav">
              {areas.map((item) => (
                <li key={item.value}>
                  {/* Updates on click as well as on hashchange, which fires a task later. */}
                  <a
                    href={`#${item.value}`}
                    aria-current={item.value === area ? "page" : undefined}
                    onClick={() => setArea(item.value)}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <section className="screen" aria-labelledby={`${uid}-area`}>
            <h2 id={`${uid}-area`}>{current.label}</h2>
            {content[current.value]}
          </section>
        </div>
      ) : (
        <Tabs defaultValue="general">
          <TabsList className="row" aria-label="Settings">
            <TabsTab value="general">General</TabsTab>
            <TabsTab value="members">Members</TabsTab>
            <TabsTab value="notifications">Notifications</TabsTab>
          </TabsList>

          <TabsPanel value="general" className="screen">
            {general}
          </TabsPanel>
          <TabsPanel value="members" className="screen">
            {members}
          </TabsPanel>
          <TabsPanel value="notifications">{notificationSettings}</TabsPanel>
        </Tabs>
      )}

      {alertDialog && confirmDialog()}
      {detailDialog && memberDialog()}

      <Button className="button" onClick={() => save(settings)}>
        Save settings
      </Button>
    </main>
  )
}

function mounter(options: Options) {
  return (root: HTMLElement) => createRoot(root).render(<Screen {...options} />)
}

export { mounter }
