import { roles, type Me } from '../../auth/session';
import { useUrlView } from '../../app/useUrlView';
import { supplySections } from '../../app/routeViews';

import { Tabs } from '../../components/ui/Tabs';
import { ItemCatalogPage } from '../catalog/ItemCatalogPage';
import { NormEditor } from './NormEditor';
import { ReplenishmentParametersEditor } from './ReplenishmentParametersEditor';
import { SupplyGapInbox } from './SupplyGapInbox';
import '../supply/compact-operations.css';

/**
 * Operations: warehouse shortage aggregates, including live team-request shortfalls, and the goods catalog.
 * Individual SOS and mission records stay in their authorized workspaces.
 */
export function SupplyGapsPage({ user }: { user: Me }) {
  const canManage = roles(user).has('OPERATIONS_MANAGER');
  const [section, setSection] = useUrlView('section', supplySections, 'gaps');

  return (
    <div className="operations-workspace supply-page">
      {canManage && <Tabs
        ariaLabel="Thiếu hàng và danh mục"
        idBase="supply-page"
        className="supply-page__tabs"
        items={[
          { id: 'gaps', label: 'Cảnh báo thiếu hàng' },
          { id: 'catalog', label: 'Vật phẩm' },
          { id: 'norms', label: 'Định mức' },
        ]}
        value={section}
        onChange={(value) => setSection(value as (typeof supplySections)[number])}
      />}
      <div role="tabpanel" id="supply-page-tabpanel" aria-labelledby={`supply-page-tab-${section}`} className="supply-page__content">
        {(!canManage || section === 'gaps') && <SupplyGapInbox user={user} />}
        {canManage && section === 'catalog' && <ItemCatalogPage user={user} />}
        {canManage && section === 'norms' && <><NormEditor user={user} />{user.grants.some(grant => grant.role_code === 'OPERATIONS_MANAGER' && grant.scope_type === 'SYSTEM') && <ReplenishmentParametersEditor user={user} />}</>}
      </div>
    </div>
  );
}
