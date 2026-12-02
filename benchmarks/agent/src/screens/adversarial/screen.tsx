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
import { Select } from "@base-ui/react/select"
import { Switch } from "@base-ui/react/switch"
import { Tabs } from "@base-ui/react/tabs"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"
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
  // How a member becomes an admin: the row menu's "Make admin", a "Change role"
  // submenu with Admin and Member, a Role select on the row, or an "Admins"
  // multi-select combobox, or a Role select in an "Edit <name>" dialog opened
  // from the row.
  role?: "menu" | "submenu" | "select" | "combobox" | "dialog"
  // How a member is removed: the row menu's "Remove" and an alert dialog, a
  // "Remove" button on the row and an alert dialog, or a "Remove" button on the
  // row that asks in a popover, or "Remove member…" in a "More" submenu of the
  // row menu and an alert dialog.
  remove?: "dialog" | "button" | "popover" | "submenu"
  // The alert dialog's button that removes the member.
  confirm?: string
  // What holds each channel's notifications, and what each notification is.
  // "disclosure" is a plain button with aria-expanded and aria-controls, and a
  // panel that is hidden while closed.
  sections?: "accordion" | "collapsible" | "disclosure"
  notification?: "switch" | "toggle" | "checkbox"
  // The visibility field: a select, or a filterable single-select combobox.
  visibility?: "select" | "combobox"
  // Eight members a page, with a search field.
  paginate?: boolean
}

const pageSize = 8
const visibilityItems = Combobox.createItems(visibilities, {
  getValue: (item) => item.value,
  getLabel: (item) => item.label,
})
const roles = [
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
]

function Screen({
  role = "menu",
  remove = "dialog",
  confirm = "Remove",
  sections = "accordion",
  notification = "switch",
  paginate = false,
  visibility = "select",
}: Options) {
  const [settings, setSettings] = React.useState(initialSettings)
  const [removing, setRemoving] = React.useState<Member | null>(null)
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(0)
  const adminsId = React.useId()
  const visibilityId = React.useId()
  const panelId = React.useId()
  const [editing, setEditing] = React.useState<string | null>(null)
  const [expanded, setExpanded] = React.useState<string[]>([])
  const update = (patch: Partial<Settings>) =>
    setSettings((current) => ({ ...current, ...patch }))
  const setRole = (id: string, value: string) =>
    update({
      members: settings.members.map((member) =>
        member.id === id ? { ...member, role: value } : member
      ),
    })
  const removeMember = (id: string) =>
    update({ members: settings.members.filter((member) => member.id !== id) })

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

  const hasMenu = role === "menu" || role === "submenu" || remove === "dialog" || remove === "submenu"
  const alertDialog = remove === "dialog" || remove === "button" || remove === "submenu"
  const edited = settings.members.find((member) => member.id === editing) ?? null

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
              {remove === "dialog" && (
                <Menu.Item className="item" onClick={() => setRemoving(member)}>
                  Remove
                </Menu.Item>
              )}
              {remove === "submenu" && (
                <Menu.SubmenuRoot>
                  <Menu.SubmenuTrigger className="item">More</Menu.SubmenuTrigger>
                  <Menu.Portal>
                    <Menu.Positioner sideOffset={4}>
                      <Menu.Popup className="popup">
                        <Menu.Item className="item" onClick={() => setRemoving(member)}>
                          Remove member…
                        </Menu.Item>
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.SubmenuRoot>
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
                <Popover.Close className="button" onClick={() => removeMember(member.id)}>
                  Remove
                </Popover.Close>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    )
  }

  function notifications(channel: (typeof channels)[number]) {
    const values = settings[channel.value]
    const set = (key: string, on: boolean) =>
      update({ [channel.value]: { ...values, [key]: on } })
    if (notification === "toggle") {
      return (
        <ToggleGroup
          className="row"
          aria-label={`${channel.label} notifications`}
          multiple
          value={channel.notifications.filter((item) => values[item.value]).map((item) => item.value)}
          onValueChange={(on) =>
            update({
              [channel.value]: Object.fromEntries(
                channel.notifications.map((item) => [item.value, on.includes(item.value)])
              ),
            })
          }
        >
          {channel.notifications.map((item) => (
            <Toggle key={item.value} value={item.value} className="button">
              {item.label}
            </Toggle>
          ))}
        </ToggleGroup>
      )
    }
    if (notification === "checkbox") {
      return channel.notifications.map((item) => (
        <label key={item.value} className="choice">
          <Checkbox.Root
            className="switch"
            checked={values[item.value]}
            onCheckedChange={(on) => set(item.value, on)}
          >
            <Checkbox.Indicator>✓</Checkbox.Indicator>
          </Checkbox.Root>
          {item.label}
        </label>
      ))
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

  return (
    <main className="screen">
      <h1>Project settings</h1>
      <Tabs.Root defaultValue="general">
        <Tabs.List className="row" aria-label="Settings">
          <Tabs.Tab value="general">General</Tabs.Tab>
          <Tabs.Tab value="members">Members</Tabs.Tab>
          <Tabs.Tab value="notifications">Notifications</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="general" className="screen">
          <Field.Root className="field">
            <Field.Label>Project name</Field.Label>
            <Field.Control value={settings.name} onValueChange={(name) => update({ name })} />
          </Field.Root>
          {visibility === "combobox" ? (
            <Combobox.Root
              items={visibilityItems}
              value={settings.visibility}
              onValueChange={(value) => update({ visibility: (value as string | null) ?? "" })}
            >
              <div className="field">
                <label htmlFor={visibilityId}>Visibility</label>
                <Combobox.Input id={visibilityId} className="trigger" />
              </div>
              <Combobox.Portal>
                <Combobox.Positioner sideOffset={4}>
                  <Combobox.Popup className="popup">
                    <Combobox.Empty>No match.</Combobox.Empty>
                    <Combobox.List>
                      {(item: (typeof visibilities)[number]) => (
                        <Combobox.Item key={item.value} value={item.value} className="item">
                          {item.label}
                        </Combobox.Item>
                      )}
                    </Combobox.List>
                  </Combobox.Popup>
                </Combobox.Positioner>
              </Combobox.Portal>
            </Combobox.Root>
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
                <Select.Popup className="popup">
                  {visibilities.map((item) => (
                    <Select.Item key={item.value} value={item.value} className="item">
                      <Select.ItemText>{item.label}</Select.ItemText>
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Positioner>
            </Select.Portal>
          </Select.Root>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="members" className="screen">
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
          <ul className="members">
            {shown.map((member) => (
              <li key={member.id} className="row">
                <span className="name">{member.name}</span>
                {role === "select" ? roleSelect(member) : <span>{member.role === "admin" ? "Admin" : "Member"}</span>}
                {role === "dialog" && (
                  <Button className="button" aria-label={`Edit ${member.name}`} onClick={() => setEditing(member.id)}>
                    Edit
                  </Button>
                )}
                {hasMenu && rowMenu(member)}
                {remove === "button" && (
                  <Button className="button" onClick={() => setRemoving(member)}>
                    Remove
                  </Button>
                )}
                {remove === "popover" && removePopover(member)}
              </li>
            ))}
          </ul>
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
        </Tabs.Panel>

        <Tabs.Panel value="notifications">
          {sections === "disclosure" ? (
            channels.map((channel) => {
              const open = expanded.includes(channel.value)
              const id = `${panelId}-${channel.value}`
              return (
                <div key={channel.value}>
                  <h3>
                    <button
                      type="button"
                      className="button"
                      aria-expanded={open}
                      aria-controls={id}
                      onClick={() =>
                        setExpanded(open ? expanded.filter((value) => value !== channel.value) : [...expanded, channel.value])
                      }
                    >
                      {channel.label}
                    </button>
                  </h3>
                  <div id={id} className="screen" hidden={!open}>
                    {notifications(channel)}
                  </div>
                </div>
              )
            })
          ) : sections === "accordion" ? (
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
          ) : (
            channels.map((channel) => (
              <Collapsible.Root key={channel.value}>
                <h3>
                  <Collapsible.Trigger className="button">{channel.label}</Collapsible.Trigger>
                </h3>
                <Collapsible.Panel className="screen">{notifications(channel)}</Collapsible.Panel>
              </Collapsible.Root>
            ))
          )}
        </Tabs.Panel>
      </Tabs.Root>

      {role === "dialog" && (
        <Dialog.Root open={edited !== null} onOpenChange={(open) => !open && setEditing(null)}>
          <Dialog.Portal>
            <Dialog.Backdrop className="backdrop" />
            <Dialog.Popup className="dialog">
              <Dialog.Title>Edit {edited?.name}</Dialog.Title>
              {edited && roleSelect(edited)}
              <Dialog.Close className="button">Done</Dialog.Close>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      {alertDialog && (
        <AlertDialog.Root open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
          <AlertDialog.Portal>
            <AlertDialog.Backdrop className="backdrop" />
            <AlertDialog.Popup className="dialog">
              <AlertDialog.Title>Remove {removing?.name}?</AlertDialog.Title>
              <AlertDialog.Description>They lose access to this project right away.</AlertDialog.Description>
              <div className="row">
                <AlertDialog.Close className="button">Cancel</AlertDialog.Close>
                <AlertDialog.Close
                  className="button"
                  onClick={() => removing && removeMember(removing.id)}
                >
                  {confirm}
                </AlertDialog.Close>
              </div>
            </AlertDialog.Popup>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}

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
