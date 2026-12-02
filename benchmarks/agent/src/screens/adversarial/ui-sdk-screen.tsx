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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs"
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle"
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

function Screen({
  role = "menu",
  remove = "dialog",
  confirm = "Remove",
  sections = "accordion",
  notification = "switch",
  paginate = false,
}: Options) {
  const [settings, setSettings] = React.useState(initialSettings)
  const [removing, setRemoving] = React.useState<Member | null>(null)
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(0)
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
  const admins = settings.members.filter((member) => member.role === "admin").map((member) => member.id)
  const nameOf = (id: string) => settings.members.find((member) => member.id === id)?.name ?? id

  const hasMenu = role === "menu" || role === "submenu" || remove === "dialog"
  const alertDialog = remove === "dialog" || remove === "button"

  function rowMenu(member: Member) {
    return (
      <Menu
        onAction={(action) =>
          action === "remove"
            ? setRemoving(member)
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
          {remove === "dialog" && (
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
            <PopoverClose className="button" onClick={() => removeMember(member.id)}>
              Remove
            </PopoverClose>
          </div>
        </PopoverContent>
      </Popover>
    )
  }

  function notifications(channel: (typeof channels)[number]) {
    const values = settings[channel.value]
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
                channel.notifications.map((item) => [item.value, (on as string[]).includes(item.value)])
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

  return (
    <main className="screen">
      <h1>Project settings</h1>
      <Tabs defaultValue="general">
        <TabsList className="row" aria-label="Settings">
          <TabsTab value="general">General</TabsTab>
          <TabsTab value="members">Members</TabsTab>
          <TabsTab value="notifications">Notifications</TabsTab>
        </TabsList>

        <TabsPanel value="general" className="screen">
          <Field className="field">
            <FieldLabel>Project name</FieldLabel>
            <Input value={settings.name} onValueChange={(name) => update({ name })} />
          </Field>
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
        </TabsPanel>

        <TabsPanel value="members" className="screen">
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
          <ul className="members">
            {shown.map((member) => (
              <li key={member.id} className="row">
                <span className="name">{member.name}</span>
                {role === "select" ? roleSelect(member) : <span>{member.role === "admin" ? "Admin" : "Member"}</span>}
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
        </TabsPanel>

        <TabsPanel value="notifications">
          {sections === "accordion" ? (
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
          ) : (
            channels.map((channel) => (
              <Collapsible key={channel.value}>
                <h3>
                  <CollapsibleTrigger className="button">{channel.label}</CollapsibleTrigger>
                </h3>
                <CollapsiblePanel className="screen">{notifications(channel)}</CollapsiblePanel>
              </Collapsible>
            ))
          )}
        </TabsPanel>
      </Tabs>

      {alertDialog && (
        <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
          <AlertDialogBackdrop className="backdrop" />
          <AlertDialogContent className="dialog">
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>They lose access to this project right away.</AlertDialogDescription>
            <div className="row">
              <AlertDialogClose className="button">Cancel</AlertDialogClose>
              <AlertDialogClose className="button" onClick={() => removing && removeMember(removing.id)}>
                {confirm}
              </AlertDialogClose>
            </div>
          </AlertDialogContent>
        </AlertDialog>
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

export { mounter }
