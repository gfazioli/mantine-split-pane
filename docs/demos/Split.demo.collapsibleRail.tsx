import { Split, type SplitPaneHandlers } from '@gfazioli/mantine-split-pane';
import { ActionIcon, Button, NavLink, Paper, Stack, Title, Tooltip } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';
import {
  IconFolder,
  IconGitBranch,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconSearch,
  IconSettings,
} from '@tabler/icons-react';
import { useRef, useState } from 'react';

const items = [
  { icon: IconFolder, label: 'Explorer' },
  { icon: IconSearch, label: 'Search' },
  { icon: IconGitBranch, label: 'Source control' },
  { icon: IconSettings, label: 'Settings' },
];

function Demo() {
  const sidebarRef = useRef<SplitPaneHandlers>(null);
  const [collapsed, setCollapsed] = useState(false);
  const ToggleIcon = collapsed ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse;

  return (
    <Stack align="flex-start">
      <Button
        variant="default"
        leftSection={<ToggleIcon size={16} />}
        onClick={() => sidebarRef.current?.toggleCollapse?.()}
      >
        {collapsed ? 'Expand' : 'Collapse'} sidebar
      </Button>

      <Split w="100%">
        <Split.Pane
          ref={sidebarRef}
          initialWidth={220}
          minWidth={180}
          collapsible
          collapseThreshold={120}
          collapsedSize={56}
          onCollapseChange={setCollapsed}
        >
          <Paper withBorder w="100%" mih="100%" p={8}>
            <Stack gap={4} align={collapsed ? 'center' : 'stretch'}>
              {items.map(({ icon: Icon, label }) =>
                collapsed ? (
                  <Tooltip key={label} label={label} position="right">
                    <ActionIcon variant="subtle" color="gray" size="lg" aria-label={label}>
                      <Icon size={18} />
                    </ActionIcon>
                  </Tooltip>
                ) : (
                  <NavLink
                    key={label}
                    component="button"
                    label={label}
                    leftSection={<Icon size={18} />}
                  />
                )
              )}
            </Stack>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow>
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Editor</Title>
          </Paper>
        </Split.Pane>
      </Split>
    </Stack>
  );
}

const code = `
import { useRef, useState } from 'react';
import { Split, type SplitPaneHandlers } from '@gfazioli/mantine-split-pane';
import { ActionIcon, Button, NavLink, Paper, Stack, Title, Tooltip } from '@mantine/core';
import {
  IconFolder,
  IconGitBranch,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconSearch,
  IconSettings,
} from '@tabler/icons-react';

const items = [
  { icon: IconFolder, label: 'Explorer' },
  { icon: IconSearch, label: 'Search' },
  { icon: IconGitBranch, label: 'Source control' },
  { icon: IconSettings, label: 'Settings' },
];

function Demo() {
  const sidebarRef = useRef<SplitPaneHandlers>(null);
  const [collapsed, setCollapsed] = useState(false);
  const ToggleIcon = collapsed ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse;

  return (
    <Stack align="flex-start">
      <Button
        variant="default"
        leftSection={<ToggleIcon size={16} />}
        onClick={() => sidebarRef.current?.toggleCollapse?.()}
      >
        {collapsed ? 'Expand' : 'Collapse'} sidebar
      </Button>

      <Split w="100%">
        <Split.Pane
          ref={sidebarRef}
          initialWidth={220}
          minWidth={180}
          collapsible
          collapseThreshold={120}
          collapsedSize={56}
          onCollapseChange={setCollapsed}
        >
          <Paper withBorder w="100%" mih="100%" p={8}>
            <Stack gap={4} align={collapsed ? 'center' : 'stretch'}>
              {items.map(({ icon: Icon, label }) =>
                collapsed ? (
                  <Tooltip key={label} label={label} position="right">
                    <ActionIcon variant="subtle" color="gray" size="lg" aria-label={label}>
                      <Icon size={18} />
                    </ActionIcon>
                  </Tooltip>
                ) : (
                  <NavLink
                    key={label}
                    component="button"
                    label={label}
                    leftSection={<Icon size={18} />}
                  />
                )
              )}
            </Stack>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow>
          <Paper withBorder w="100%" mih="100%" p="md">
            <Title order={4}>Editor</Title>
          </Paper>
        </Split.Pane>
      </Split>
    </Stack>
  );
}
`;

export const collapsibleRail: MantineDemo = {
  type: 'code',
  component: Demo,
  code,
  defaultExpanded: false,
};
