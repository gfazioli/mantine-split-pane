import { Split } from '@gfazioli/mantine-split-pane';
import { Paper, Title } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';

function Demo(props: { disabled?: boolean }) {
  return (
    <Split>
      <Split.Pane initialWidth={180}>
        <Paper withBorder w="100%" mih="100%" p="md">
          <Title order={4}>Toolbar</Title>
        </Paper>
      </Split.Pane>

      <Split.Resizer {...props} />

      <Split.Pane grow>
        <Paper withBorder w="100%" mih="100%" p="md">
          <Title order={4}>Content</Title>
        </Paper>
      </Split.Pane>

      <Split.Resizer />

      <Split.Pane initialWidth={200}>
        <Paper withBorder w="100%" mih="100%" p="md">
          <Title order={4}>Inspector</Title>
        </Paper>
      </Split.Pane>
    </Split>
  );
}

const code = `
import { Split } from '@gfazioli/mantine-split-pane';
import { Paper, Title } from '@mantine/core';

function Demo() {
  return (
    <Split>
      <Split.Pane initialWidth={180}>
        <Paper withBorder w="100%" mih="100%" p="md">
          <Title order={4}>Toolbar</Title>
        </Paper>
      </Split.Pane>

      <Split.Resizer{{props}} />

      <Split.Pane grow>
        <Paper withBorder w="100%" mih="100%" p="md">
          <Title order={4}>Content</Title>
        </Paper>
      </Split.Pane>

      <Split.Resizer />

      <Split.Pane initialWidth={200}>
        <Paper withBorder w="100%" mih="100%" p="md">
          <Title order={4}>Inspector</Title>
        </Paper>
      </Split.Pane>
    </Split>
  );
}
`;

export const disabled: MantineDemo = {
  type: 'configurator',
  component: Demo,
  code,
  controls: [
    {
      prop: 'disabled',
      type: 'boolean',
      initialValue: true,
      libraryValue: false,
    },
  ],
};
