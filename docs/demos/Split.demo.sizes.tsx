import { Split } from '@gfazioli/mantine-split-pane';
import { Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';
import { useState } from 'react';

type Sizes = Array<number | string>;

function Demo() {
  const [history, setHistory] = useState<Sizes[]>([['25%', '50%', '25%']]);
  const sizes = history[history.length - 1];
  const push = (next: Sizes) => setHistory((current) => [...current, next]);

  return (
    <Stack>
      <Group>
        <Button variant="default" onClick={() => push(['25%', '50%', '25%'])}>
          Editor
        </Button>
        <Button variant="default" onClick={() => push([120, '20%', '60%'])}>
          Preview
        </Button>
        <Button
          onClick={() => setHistory((current) => current.slice(0, -1))}
          disabled={history.length === 1}
        >
          Undo
        </Button>
      </Group>

      <Split sizes={sizes} onSizesChange={push}>
        <Split.Pane minWidth={80}>
          <Paper withBorder p="md">
            <Title order={4}>Files</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane minWidth={80}>
          <Paper withBorder p="md">
            <Title order={4}>Code</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow minWidth={80}>
          <Paper withBorder p="md">
            <Title order={4}>Preview</Title>
          </Paper>
        </Split.Pane>
      </Split>

      <Text size="sm" c="dimmed">
        {sizes
          .map((size) => (typeof size === 'number' ? `${Math.round(size)}px` : size))
          .join(' / ')}
      </Text>
    </Stack>
  );
}

const code = `
import { Split } from '@gfazioli/mantine-split-pane';
import { Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';

type Sizes = Array<number | string>;

function Demo() {
  const [history, setHistory] = useState<Sizes[]>([['25%', '50%', '25%']]);
  const sizes = history[history.length - 1];
  const push = (next: Sizes) => setHistory((current) => [...current, next]);

  return (
    <Stack>
      <Group>
        <Button variant="default" onClick={() => push(['25%', '50%', '25%'])}>
          Editor
        </Button>
        <Button variant="default" onClick={() => push([120, '20%', '60%'])}>
          Preview
        </Button>
        <Button
          onClick={() => setHistory((current) => current.slice(0, -1))}
          disabled={history.length === 1}
        >
          Undo
        </Button>
      </Group>

      <Split sizes={sizes} onSizesChange={push}>
        <Split.Pane minWidth={80}>
          <Paper withBorder p="md">
            <Title order={4}>Files</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane minWidth={80}>
          <Paper withBorder p="md">
            <Title order={4}>Code</Title>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow minWidth={80}>
          <Paper withBorder p="md">
            <Title order={4}>Preview</Title>
          </Paper>
        </Split.Pane>
      </Split>

      <Text size="sm" c="dimmed">
        {sizes.map((size) => (typeof size === 'number' ? \`\${Math.round(size)}px\` : size)).join(' / ')}
      </Text>
    </Stack>
  );
}
`;

export const sizes: MantineDemo = {
  type: 'code',
  component: Demo,
  code,
  defaultExpanded: false,
};
