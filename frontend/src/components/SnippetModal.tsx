import { Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useModelDetail } from '../api/models';
import { ErrorState, LoadingState } from './DataState';
import { SnippetTabs } from './SnippetTabs';

/** Copyable harness config for one model. A form-like modal: `lg` and centred, like Run tests. */
export function SnippetModal({ modelId, onClose }: { modelId: number | null; onClose: () => void }) {
  const mobile = useMediaQuery('(max-width: 48em)');
  const detail = useModelDetail(modelId);
  const title = detail.data ? `Config — ${detail.data.row.name}` : 'Config';

  return (
    <Modal
      opened={modelId !== null}
      onClose={onClose}
      title={title}
      size="lg"
      centered
      fullScreen={mobile}
      closeButtonProps={{ 'aria-label': 'Close' }}
      styles={{ title: { fontWeight: 700 } }}
    >
      {detail.isPending && <LoadingState />}
      {detail.isError && <ErrorState message={detail.error.message} />}
      {detail.data && <SnippetTabs key={detail.data.row.id} detail={detail.data} />}
    </Modal>
  );
}
