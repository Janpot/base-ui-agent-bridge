import { Accordion } from "@base-ui/react/accordion"
import type { ComponentProps, ReactNode } from "react"

export function Section({ name, children, ...props }: ComponentProps<typeof Accordion.Trigger> & {
  name: string; children?: ReactNode;
}) {
  return <Accordion.Item value={name}>
    <Accordion.Header><Accordion.Trigger {...props}>{name}</Accordion.Trigger></Accordion.Header>
    <Accordion.Panel>{children ?? name}</Accordion.Panel>
  </Accordion.Item>
}
