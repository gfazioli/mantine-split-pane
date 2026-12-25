import { Split, type SplitRedistribute } from '@gfazioli/mantine-split-pane';
import { Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';
import { useState } from 'react';

function Demo() {
  const [redistribute, setRedistribute] = useState<SplitRedistribute>('nearest');

  return (
    <Stack>
      <SegmentedControl
        aria-label="Redistribution strategy"
        value={redistribute as string}
        onChange={(value) => setRedistribute(value as SplitRedistribute)}
        data={['none', 'nearest', 'equal']}
      />

      <Split redistribute={redistribute}>
        <Split.Pane initialWidth="34%" minWidth={90}>
          <Paper withBorder p="md">
            <Title order={4}>Pane 1</Title>
            <Text size="sm" c="dimmed">
              min 90
            </Text>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane initialWidth="33%" minWidth={90}>
          <Paper withBorder p="md">
            <Title order={4}>Pane 2</Title>
            <Text size="sm" c="dimmed">
              min 90
            </Text>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow initialWidth="33%" minWidth={90}>
          <Paper withBorder p="md">
            <Title order={4}>Pane 3</Title>
            <Text size="sm" c="dimmed">
              min 90
            </Text>
          </Paper>
        </Split.Pane>
      </Split>
    </Stack>
  );
}

const code = `
import { Split, type SplitRedistribute } from '@gfazioli/mantine-split-pane';
import { Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';

function Demo() {
  const [redistribute, setRedistribute] = useState<SplitRedistribute>('nearest');

  return (
    <Stack>
      <SegmentedControl
        aria-label="Redistribution strategy"
        value={redistribute as string}
        onChange={(value) => setRedistribute(value as SplitRedistribute)}
        data={['none', 'nearest', 'equal']}
      />

      <Split redistribute={redistribute}>
        <Split.Pane initialWidth="34%" minWidth={90}>
          <Paper withBorder p="md">
            <Title order={4}>Pane 1</Title>
            <Text size="sm" c="dimmed">
              min 90
            </Text>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane initialWidth="33%" minWidth={90}>
          <Paper withBorder p="md">
            <Title order={4}>Pane 2</Title>
            <Text size="sm" c="dimmed">
              min 90
            </Text>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow initialWidth="33%" minWidth={90}>
          <Paper withBorder p="md">
            <Title order={4}>Pane 3</Title>
            <Text size="sm" c="dimmed">
              min 90
            </Text>
          </Paper>
        </Split.Pane>
      </Split>
    </Stack>
  );
}
`;

export const redistribute: MantineDemo = {
  type: 'code',
  component: Demo,
  code,
  defaultExpanded: false,
};
