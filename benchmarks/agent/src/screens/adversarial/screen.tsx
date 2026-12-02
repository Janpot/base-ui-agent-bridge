// The Base UI settings screen (../react-base-ui.tsx) built from options, so each
// screen here changes one part of it and keeps the task and the saved settings.
// With no options it renders the original screen.
import { Accordion } from "@base-ui/react/accordion"
import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Button } from "@base-ui/react/button"
import { Checkbox } from "@base-ui/react/checkbox"
import { Collapsible } from "@base-ui/react/collapsible"
import { Combobox } from "@base-ui/react/combobox"
import { Dialog } from "@base-ui/react/dialog"
import { Field } from "@base-ui/react/field"
import { Menu } from "@base-ui/react/menu"
import { Popover } from "@base-ui/react/popover"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { Select } from "@base-ui/react/select"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { Toolbar } from "@base-ui/react/toolbar"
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

type Options = {
  // The project name: a text field, or the name as text with a "Rename project"
  // button that swaps in a field committed by its "Rename" button or Enter.
  name?: "field" | "inline"
  // The visibility: a select, or a radio group with a description per choice.
  visibility?: "select" | "radio"
  // How a member becomes an admin: the row menu's "Make admin", a "Change role"
  // submenu with Admin and Member, a Role select on the row, an "Admins"
  // multi-select combobox, a "Make admin" button in a toolbar that acts on the
  // rows selected in a members table, or a Role radio group in a dialog that the
  // member's name opens and its "Update member" button applies.
  role?: "menu" | "submenu" | "select" | "combobox" | "bulk" | "detail"
  // How a member is removed: the row menu's "Remove" and an alert dialog, a
  // "Remove" button on the row and an alert dialog, a "Remove" button on the
  // row that asks in a popover, the row menu's "Remove" and an alert dialog
  // that enables its button once the member's name is typed, a "Remove" button
  // in the members table's toolbar and an alert dialog, or a "Remove from
  // project" button in the member's dialog and an alert dialog.
  remove?: "dialog" | "button" | "popover" | "typed" | "bulk" | "detail"
  // The alert dialog's button that removes the member.
  confirm?: string
  // What holds each channel's notifications, and what each notification is: a
  // switch, a toggle button, an option in a multiple select per channel, or a
  // checkbox in one table with a row per notification and a column per channel
  // (no sections).
  sections?: "accordion" | "collapsible"
  notification?: "switch" | "toggle" | "select" | "matrix"
  // Eight members a page, with a search field.
  paginate?: boolean
  // Tabs, or a navigation landmark of links to the three sections.
  nav?: "tabs" | "sidebar"
}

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
  // The members an alert dialog asks to remove; none while it is closed.
  const [removing, setRemoving] = React.useState<Member[]>([])
  const [typed, setTyped] = React.useState("")
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [renaming, setRenaming] = React.useState<string | null>(null)
  const [selected, setSelected] = React.useState<string[]>([])
  const [detail, setDetail] = React.useState<Member | null>(null)
  const [draftRole, setDraftRole] = React.useState("member")
  const [area, setArea] = React.useState(areaFromHash)
  const adminsId = React.useId()
  const uid = React.useId()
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

  const memberItems = React.useMemo(
    () =>
      Combobox.createItems(settings.members, {
        getValue: (member) => member.id,
        getLabel: (member) => member.name,
      }),
    [settings.members]
  )
  const admins = settings.members.filter((member) => member.role === "admin").map((member) => member.id)
  const nameOf = (id: string) => settings.members.find((member) => member.id === id)?.name ?? id

  const hasMenu = role === "menu" || role === "submenu" || remove === "dialog" || remove === "typed"
  const alertDialog = remove === "dialog" || remove === "button" || remove === "typed" || remove === "bulk"
  const table = role === "bulk" || remove === "bulk"
  const detailDialog = role === "detail" || remove === "detail"
  const selectedMembers = settings.members.filter((member) => selected.includes(member.id))

  function rowMenu(member: Member) {
    return (
      <Menu.Root>
        <Menu.Trigger className="button" aria-label={`Actions for ${member.name}`}>
          ⋯
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4}>
            <Menu.Popup className="popup">
              {role === "menu" && (
                <Menu.Item
                  className="item"
                  onClick={() => setRole(member.id, member.role === "admin" ? "member" : "admin")}
                >
                  {member.role === "admin" ? "Make member" : "Make admin"}
                </Menu.Item>
              )}
              {role === "submenu" && (
                <Menu.SubmenuRoot>
                  <Menu.SubmenuTrigger className="item">Change role</Menu.SubmenuTrigger>
                  <Menu.Portal>
                    <Menu.Positioner sideOffset={4}>
                      <Menu.Popup className="popup">
                        <Menu.RadioGroup
                          value={member.role}
                          onValueChange={(value) => setRole(member.id, value as string)}
                        >
                          <Menu.RadioItem className="item" value="admin">
                            Admin
                          </Menu.RadioItem>
                          <Menu.RadioItem className="item" value="member">
                            Member
                          </Menu.RadioItem>
                        </Menu.RadioGroup>
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.SubmenuRoot>
              )}
              {(remove === "dialog" || remove === "typed") && (
                <Menu.Item className="item" onClick={() => askRemove([member])}>
                  Remove
                </Menu.Item>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    )
  }

  function roleSelect(member: Member) {
    return (
      <Select.Root
        items={roles}
        value={member.role}
        onValueChange={(value) => setRole(member.id, value as string)}
      >
        <Select.Trigger className="trigger" aria-label="Role">
          <Select.Value />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner sideOffset={4} alignItemWithTrigger={false}>
            <Select.Popup className="popup">
              {roles.map((item) => (
                <Select.Item key={item.value} value={item.value} className="item">
                  <Select.ItemText>{item.label}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    )
  }

  function removePopover(member: Member) {
    return (
      <Popover.Root>
        <Popover.Trigger className="button">Remove</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={4}>
            <Popover.Popup className="dialog">
              <Popover.Title>Remove {member.name}?</Popover.Title>
              <Popover.Description>They lose access to this project right away.</Popover.Description>
              <div className="row">
                <Popover.Close className="button">Cancel</Popover.Close>
                <Popover.Close className="button" onClick={() => removeMembers([member.id])}>
                  Remove
                </Popover.Close>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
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
    return (
      <>
        <Toolbar.Root className="row" aria-label="Selected members">
          <span>{selected.length} selected</span>
          {role === "bulk" && (
            <>
              <Toolbar.Button
                className="button"
                disabled={none}
                onClick={() => {
                  update({
                    members: settings.members.map((member) =>
                      selected.includes(member.id) ? { ...member, role: "admin" } : member
                    ),
                  })
                  setSelected([])
                }}
              >
                Make admin
              </Toolbar.Button>
              <Toolbar.Button
                className="button"
                disabled={none}
                onClick={() => {
                  update({
                    members: settings.members.map((member) =>
                      selected.includes(member.id) ? { ...member, role: "member" } : member
                    ),
                  })
                  setSelected([])
                }}
              >
                Make member
              </Toolbar.Button>
            </>
          )}
          {remove === "bulk" && (
            <Toolbar.Button className="button" disabled={none} onClick={() => askRemove(selectedMembers)}>
              Remove
            </Toolbar.Button>
          )}
        </Toolbar.Root>
        <table className="table" aria-label="Members">
          <thead>
            <tr>
              <th scope="col">
                <Checkbox.Root
                  className="checkbox"
                  aria-label="Select all members"
                  checked={allShown}
                  indeterminate={someShown && !allShown}
                  onCheckedChange={(on) => {
                    const ids = shown.map((member) => member.id)
                    setSelected((current) =>
                      on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id))
                    )
                  }}
                >
                  <Checkbox.Indicator className="checkbox-indicator">✓</Checkbox.Indicator>
                </Checkbox.Root>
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
                  <Checkbox.Root
                    className="checkbox"
                    aria-label={`Select ${member.name}`}
                    checked={selected.includes(member.id)}
                    onCheckedChange={(on) =>
                      setSelected((current) =>
                        on ? [...current, member.id] : current.filter((id) => id !== member.id)
                      )
                    }
                  >
                    <Checkbox.Indicator className="checkbox-indicator">✓</Checkbox.Indicator>
                  </Checkbox.Root>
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
    const one = removing.length === 1 ? removing[0] : null
    const ready = remove !== "typed" || (one !== null && typed.trim() === one.name)
    return (
      <AlertDialog.Root open={removing.length > 0} onOpenChange={(open) => !open && setRemoving([])}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="backdrop" />
          <AlertDialog.Popup className="dialog">
            <AlertDialog.Title>
              Remove {one ? one.name : `${removing.length} members`}?
            </AlertDialog.Title>
            <AlertDialog.Description>
              {one ? "They lose access" : `${removing.map((member) => member.name).join(", ")} lose access`} to
              this project right away.
            </AlertDialog.Description>
            {remove === "typed" && one && (
              <Field.Root className="field">
                <Field.Label>To confirm, type “{one.name}”</Field.Label>
                <Field.Control autoComplete="off" value={typed} onValueChange={setTyped} />
              </Field.Root>
            )}
            <div className="row">
              <AlertDialog.Close className="button">Cancel</AlertDialog.Close>
              <AlertDialog.Close
                className="button"
                disabled={!ready}
                onClick={() => {
                  removeMembers(removing.map((member) => member.id))
                  setSelected([])
                  setDetail(null)
                }}
              >
                {confirm}
              </AlertDialog.Close>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    )
  }

  function memberDialog() {
    const roleLabelId = `${uid}-role`
    return (
      <Dialog.Root open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <Dialog.Portal>
          <Dialog.Backdrop className="backdrop" />
          <Dialog.Popup className="dialog">
            <Dialog.Title>{detail?.name}</Dialog.Title>
            <Dialog.Description>Member of this project.</Dialog.Description>
            {role === "detail" && (
              <div className="field">
                <span id={roleLabelId} className="label">
                  Role
                </span>
                <RadioGroup
                  className="field"
                  aria-labelledby={roleLabelId}
                  value={draftRole}
                  onValueChange={(value) => setDraftRole(value as string)}
                >
                  {roles.map((item) => (
                    <div key={item.value}>
                      <label className="choice">
                        <Radio.Root
                          className="radio"
                          value={item.value}
                          aria-describedby={`${uid}-role-${item.value}`}
                        >
                          <Radio.Indicator className="radio-indicator" />
                        </Radio.Root>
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
              <Dialog.Close className="button">{role === "detail" ? "Cancel" : "Close"}</Dialog.Close>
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
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  function notifications(channel: (typeof channels)[number]) {
    const values = settings[channel.value]
    const set = (key: string, on: boolean) =>
      update({ [channel.value]: { ...values, [key]: on } })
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
          onValueChange={setAll}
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
      const labelOf = (key: string) =>
        channel.notifications.find((item) => item.value === key)?.label ?? key
      return (
        <Select.Root
          multiple
          items={channel.notifications}
          value={onKeys}
          onValueChange={(on) => setAll(on as string[])}
        >
          <div className="field">
            <Select.Label>{channel.label} notifications</Select.Label>
            <Select.Trigger className="trigger">
              <Select.Value>
                {(value: string[]) => (value.length > 0 ? value.map(labelOf).join(", ") : "None")}
              </Select.Value>
            </Select.Trigger>
          </div>
          <Select.Portal>
            <Select.Positioner sideOffset={4} alignItemWithTrigger={false}>
              <Select.Popup className="popup">
                {channel.notifications.map((item) => (
                  <Select.Item key={item.value} value={item.value} className="item row">
                    <Select.ItemIndicator className="indicator">✓</Select.ItemIndicator>
                    <Select.ItemText>{item.label}</Select.ItemText>
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
      )
    }
    return channel.notifications.map((item) => (
      <label key={item.value} className="choice">
        <Switch.Root
          className="switch"
          checked={values[item.value]}
          onCheckedChange={(on) => set(item.value, on)}
        >
          <Switch.Thumb className="switch-thumb" />
        </Switch.Root>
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
                    <Checkbox.Root
                      className="checkbox"
                      aria-labelledby={`${headerId(`event-${event.value}`)} ${headerId(channel.value)}`}
                      checked={settings[channel.value][event.value]}
                      onCheckedChange={(on) =>
                        update({ [channel.value]: { ...settings[channel.value], [event.value]: on } })
                      }
                    >
                      <Checkbox.Indicator className="checkbox-indicator">✓</Checkbox.Indicator>
                    </Checkbox.Root>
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

  const visibilityItems = visibilities.map((item) => (
    <Select.Item key={item.value} value={item.value} className="item">
      <Select.ItemText>{item.label}</Select.ItemText>
    </Select.Item>
  ))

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
          <Field.Root className="field">
            <Field.Label>Project name</Field.Label>
            <Field.Control
              autoFocus
              value={renaming}
              onValueChange={setRenaming}
              onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
            />
          </Field.Root>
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
        <Field.Root className="field">
          <Field.Label>Project name</Field.Label>
          <Field.Control value={settings.name} onValueChange={(value) => update({ name: value })} />
        </Field.Root>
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
            onValueChange={(value) => update({ visibility: value as string })}
          >
            {visibilities.map((item) => (
              <div key={item.value}>
                <label className="choice">
                  <Radio.Root
                    className="radio"
                    value={item.value}
                    aria-describedby={`${uid}-visibility-${item.value}`}
                  >
                    <Radio.Indicator className="radio-indicator" />
                  </Radio.Root>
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
        <Select.Root
          items={visibilities}
          value={settings.visibility}
          onValueChange={(value) => update({ visibility: value as string })}
        >
          <div className="field">
            <Select.Label>Visibility</Select.Label>
            <Select.Trigger className="trigger">
              <Select.Value />
            </Select.Trigger>
          </div>
          <Select.Portal>
            <Select.Positioner sideOffset={4} alignItemWithTrigger={false}>
              <Select.Popup className="popup">{visibilityItems}</Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
      )}
    </>
  )

  const members = (
    <>
      {role === "combobox" && (
        <Combobox.Root
          items={memberItems}
          multiple
          value={admins}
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
            {/* As in Base UI's multiple-select example: a native label for the chips' input. */}
            <label htmlFor={adminsId}>Admins</label>
            <Combobox.InputGroup className="trigger">
              <Combobox.Chips className="row">
                {admins.map((id) => (
                  <Combobox.Chip key={id} className="row" aria-label={nameOf(id)}>
                    {nameOf(id)}
                    <Combobox.ChipRemove aria-label={`Remove ${nameOf(id)} from admins`}>
                      ×
                    </Combobox.ChipRemove>
                  </Combobox.Chip>
                ))}
                <Combobox.Input id={adminsId} placeholder="Add an admin" />
              </Combobox.Chips>
            </Combobox.InputGroup>
          </div>
          <Combobox.Portal>
            <Combobox.Positioner sideOffset={4}>
              <Combobox.Popup className="popup">
                <Combobox.Empty>No members found.</Combobox.Empty>
                <Combobox.List>
                  {(member: Member) => (
                    <Combobox.Item key={member.id} value={member.id} className="item">
                      {member.name}
                    </Combobox.Item>
                  )}
                </Combobox.List>
              </Combobox.Popup>
            </Combobox.Positioner>
          </Combobox.Portal>
        </Combobox.Root>
      )}
      {paginate && (
        <Field.Root className="field">
          <Field.Label>Search members</Field.Label>
          <Field.Control
            value={query}
            onValueChange={(value) => {
              setQuery(value)
              setPage(0)
            }}
          />
        </Field.Root>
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
      <Accordion.Root>
        {channels.map((channel) => (
          <Accordion.Item key={channel.value} value={channel.value}>
            <Accordion.Header>
              <Accordion.Trigger className="button">{channel.label}</Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Panel className="screen">{notifications(channel)}</Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    )
  } else {
    notificationSettings = channels.map((channel) => (
      <Collapsible.Root key={channel.value}>
        <h3>
          <Collapsible.Trigger className="button">{channel.label}</Collapsible.Trigger>
        </h3>
        <Collapsible.Panel className="screen">{notifications(channel)}</Collapsible.Panel>
      </Collapsible.Root>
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
        <Tabs.Root defaultValue="general">
          <Tabs.List className="row" aria-label="Settings">
            <Tabs.Tab value="general">General</Tabs.Tab>
            <Tabs.Tab value="members">Members</Tabs.Tab>
            <Tabs.Tab value="notifications">Notifications</Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="general" className="screen">
            {general}
          </Tabs.Panel>
          <Tabs.Panel value="members" className="screen">
            {members}
          </Tabs.Panel>
          <Tabs.Panel value="notifications">{notificationSettings}</Tabs.Panel>
        </Tabs.Root>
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

export { mounter, type Options }
