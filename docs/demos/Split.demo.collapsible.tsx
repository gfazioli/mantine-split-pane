import { Split } from '@gfazioli/mantine-split-pane';
import { Badge, Group, Paper, Stack, Title } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';
import { useState } from 'react';

function Demo() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

  return (
    <Stack>
      <Group gap="xs">
        <Badge variant="light" color={sidebarCollapsed ? 'gray' : 'teal'}>
          Sidebar {sidebarCollapsed ? 'collapsed' : 'open'}
        </Badge>
        <Badge variant="light" color={inspectorCollapsed ? 'gray' : 'teal'}>
          Inspector {inspectorCollapsed ? 'collapsed' : 'open'}
        </Badge>
      </Group>

      <Split>
        <Split.Pane
          initialWidth={220}
          minWidth={160}
          collapsible
          onCollapseChange={setSidebarCollapsed}
        >
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Sidebar</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow>
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Editor</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane
          initialWidth={200}
          minWidth={140}
          collapsible
          collapseOnDoubleClick
          onCollapseChange={setInspectorCollapsed}
        >
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Inspector</Title>
          </Paper>
        </Split.Pane>
      </Split>
    </Stack>
  );
}

const code = `
import { useState } from 'react';
import { Split } from '@gfazioli/mantine-split-pane';
import { Badge, Group, Paper, Stack, Title } from '@mantine/core';

function Demo() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

  return (
    <Stack>
      <Group gap="xs">
        <Badge variant="light" color={sidebarCollapsed ? 'gray' : 'teal'}>
          Sidebar {sidebarCollapsed ? 'collapsed' : 'open'}
        </Badge>
        <Badge variant="light" color={inspectorCollapsed ? 'gray' : 'teal'}>
          Inspector {inspectorCollapsed ? 'collapsed' : 'open'}
        </Badge>
      </Group>

      <Split>
        <Split.Pane
          initialWidth={220}
          minWidth={160}
          collapsible
          onCollapseChange={setSidebarCollapsed}
        >
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Sidebar</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow>
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Editor</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane
          initialWidth={200}
          minWidth={140}
          collapsible
          collapseOnDoubleClick
          onCollapseChange={setInspectorCollapsed}
        >
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Inspector</Title>
          </Paper>
        </Split.Pane>
      </Split>
    </Stack>
  );
}
`;

export const collapsible: MantineDemo = {
  type: 'code',
  component: Demo,
  code,
  defaultExpanded: false,
};
