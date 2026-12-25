import { Split } from '@gfazioli/mantine-split-pane';
import { Box, Paper, Text, Title } from '@mantine/core';
import { MantineDemo } from '@mantinex/demo';

function Demo() {
  return (
    <Box dir="rtl">
      <Split>
        <Split.Pane initialWidth="35%" minWidth={120}>
          <Paper withBorder p="md">
            <Title order={4}>الملفات</Title>
            <Text size="sm" c="dimmed">
              اللوحة الأولى
            </Text>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow minWidth={120}>
          <Paper withBorder p="md">
            <Title order={4}>المحرر</Title>
            <Text size="sm" c="dimmed">
              اللوحة الثانية
            </Text>
          </Paper>
        </Split.Pane>
      </Split>
    </Box>
  );
}

const code = `
import { Split } from '@gfazioli/mantine-split-pane';
import { Box, Paper, Text, Title } from '@mantine/core';

function Demo() {
  return (
    <Box dir="rtl">
      <Split>
        <Split.Pane initialWidth="35%" minWidth={120}>
          <Paper withBorder p="md">
            <Title order={4}>الملفات</Title>
            <Text size="sm" c="dimmed">
              اللوحة الأولى
            </Text>
          </Paper>
        </Split.Pane>

        <Split.Resizer />

        <Split.Pane grow minWidth={120}>
          <Paper withBorder p="md">
            <Title order={4}>المحرر</Title>
            <Text size="sm" c="dimmed">
              اللوحة الثانية
            </Text>
          </Paper>
        </Split.Pane>
      </Split>
    </Box>
  );
}
`;

export const rtl: MantineDemo = {
  type: 'code',
  component: Demo,
  code,
  defaultExpanded: false,
};
