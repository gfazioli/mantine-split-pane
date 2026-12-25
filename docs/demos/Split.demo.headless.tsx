import { useSplit } from '@gfazioli/mantine-split-pane';
import { Box, Button, Flex, Group, Paper, Text } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';
import { Fragment } from 'react';

const panes = [
  { label: 'Files', initialSize: 160, min: 120, collapsible: true },
  { label: 'Code', initialSize: '45%', min: 120 },
  { label: 'Preview', grow: true, min: 120 },
];

function Demo() {
  const split = useSplit({ panes, redistribute: 'nearest', snapPoints: ['50%'] });

  return (
    <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
      <Flex ref={split.ref} h={220}>
        {panes.map((pane, index) => (
          <Fragment key={pane.label}>
            <Box {...split.getPaneProps({ index })}>
              <Text p="md" fw={500}>
                {pane.label}
              </Text>
            </Box>

            {index < panes.length - 1 && (
              <Flex
                {...split.getResizerProps({ index })}
                className="mantine-focus-auto"
                w={12}
                justify="center"
                align="center"
                bg="var(--mantine-color-default-hover)"
              >
                <Box w={2} h={24} bg="var(--mantine-color-dimmed)" />
              </Flex>
            )}
          </Fragment>
        ))}
      </Flex>

      <Group p="xs" gap="xs" bg="var(--mantine-color-default-hover)">
        <Button size="compact-xs" variant="default" onClick={() => split.toggleCollapse(0)}>
          {split.collapsed[0] ? 'Show files' : 'Hide files'}
        </Button>
        <Button size="compact-xs" variant="default" onClick={split.reset}>
          Reset
        </Button>
        <Text size="xs" c="dimmed" ml="auto">
          {split.sizes.map((size) => `${Math.round(size)}px`).join(' / ')}
        </Text>
      </Group>
    </Paper>
  );
}

const code = `
import { useSplit } from '@gfazioli/mantine-split-pane';
import { Box, Button, Flex, Group, Paper, Text } from '@mantine/core';
import { Fragment } from 'react';

const panes = [
  { label: 'Files', initialSize: 160, min: 120, collapsible: true },
  { label: 'Code', initialSize: '45%', min: 120 },
  { label: 'Preview', grow: true, min: 120 },
];

function Demo() {
  const split = useSplit({ panes, redistribute: 'nearest', snapPoints: ['50%'] });

  return (
    <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
      <Flex ref={split.ref} h={220}>
        {panes.map((pane, index) => (
          <Fragment key={pane.label}>
            <Box {...split.getPaneProps({ index })}>
              <Text p="md" fw={500}>
                {pane.label}
              </Text>
            </Box>

            {index < panes.length - 1 && (
              <Flex
                {...split.getResizerProps({ index })}
                className="mantine-focus-auto"
                w={12}
                justify="center"
                align="center"
                bg="var(--mantine-color-default-hover)"
              >
                <Box w={2} h={24} bg="var(--mantine-color-dimmed)" />
              </Flex>
            )}
          </Fragment>
        ))}
      </Flex>

      <Group p="xs" gap="xs" bg="var(--mantine-color-default-hover)">
        <Button size="compact-xs" variant="default" onClick={() => split.toggleCollapse(0)}>
          {split.collapsed[0] ? 'Show files' : 'Hide files'}
        </Button>
        <Button size="compact-xs" variant="default" onClick={split.reset}>
          Reset
        </Button>
        <Text size="xs" c="dimmed" ml="auto">
          {split.sizes.map((size) => \`\${Math.round(size)}px\`).join(' / ')}
        </Text>
      </Group>
    </Paper>
  );
}
`;

export const headless: MantineDemo = {
  type: 'code',
  component: Demo,
  code,
  defaultExpanded: false,
};
