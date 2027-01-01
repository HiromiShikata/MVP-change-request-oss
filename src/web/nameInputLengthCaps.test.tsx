import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

import { ONE_LINE_TEXT_MAX_LENGTH } from "@/domain/entity/textLimit";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  Event: dom.window.Event,
  FormData: dom.window.FormData,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
const { render } = await import("@testing-library/react");

import { OrganizationForm } from "./organization/adapter/presentation/OrganizationForm";
import { ProfileForm } from "./profile/adapter/presentation/ProfileForm";
import { RoleForm } from "./role/adapter/presentation/RoleForm";
import { TenantCreateForm } from "./tenant/adapter/presentation/TenantCreateForm";
import { TenantSettingsForm } from "./tenantSettings/adapter/presentation/TenantSettingsForm";
import { UserEditForm } from "./user/adapter/presentation/UserEditForm";
import { UserInviteForm } from "./user/adapter/presentation/UserInviteForm";
import { UserInvitationAcceptForm } from "./userInvitation/adapter/presentation/UserInvitationAcceptForm";

const noop = () => undefined;

function maxLengthOfField(container: HTMLElement, name: string): string | null {
  const element = container.querySelector(`input[name="${name}"]`);
  expect(element, `input[name=${name}] is rendered`).not.toBeNull();
  return element?.getAttribute("maxlength") ?? null;
}

describe("name input fields carry the server name limit", () => {
  it("caps every one-line name field that the server limits", () => {
    const limit = String(2 * ONE_LINE_TEXT_MAX_LENGTH);
    const cases: Array<[string, HTMLElement, string]> = [];
    const tenantCreate = render(
      <TenantCreateForm pending={false} failure={null} onSubmit={noop} />,
    );
    cases.push(
      ["tenant name", tenantCreate.container, "name"],
      ["tenant owner name", tenantCreate.container, "ownerName"],
    );
    cases.push(["tenant owner email", tenantCreate.container, "ownerEmail"]);
    const organization = render(
      <OrganizationForm
        organization={null}
        pending={false}
        failure={null}
        onSubmit={noop}
      />,
    );
    cases.push(
      ["organization code", organization.container, "code"],
      ["organization name", organization.container, "name"],
    );
    const roleFormProps = {
      role: null,
      permissionScopes: [],
      customers: [],
      pending: false,
      failure: null,
      onSubmit: noop,
    };
    const role = render(<RoleForm {...roleFormProps} />);
    cases.push(["role name", role.container, "name"]);
    const profile = render(
      <ProfileForm
        name="Profile"
        email="profile@example.com"
        pending={false}
        failure={null}
        message={null}
        onSubmit={noop}
      />,
    );
    cases.push(["profile name", profile.container, "name"]);
    const settings = render(
      <TenantSettingsForm
        settings={{ name: "Tenant", aiModel: null, monthlyUsageLimit: null }}
        pending={false}
        failure={null}
        message={null}
        onSubmit={noop}
      />,
    );
    cases.push(["tenant settings name", settings.container, "name"]);
    const invite = render(
      <UserInviteForm
        roles={[]}
        organizations={[]}
        pending={false}
        failure={null}
        onSubmit={noop}
      />,
    );
    cases.push(["user invite name", invite.container, "name"]);
    cases.push(["user invite email", invite.container, "email"]);
    const accept = render(
      <UserInvitationAcceptForm
        invitation={
          {
            email: "invitee@example.com",
            name: "Invitee",
            tenantName: "Tenant",
          } as never
        }
        pending={false}
        failure={null}
        onSubmit={noop}
      />,
    );
    cases.push(["invitation accept name", accept.container, "name"]);
    const edit = render(
      <UserEditForm
        user={
          {
            id: "user-a",
            name: "User",
            email: "user@example.com",
            status: "active",
            roles: [],
            organizations: [],
            viewableOrganizations: [],
          } as never
        }
        roles={[]}
        organizations={[]}
        pending={false}
        failure={null}
        message={null}
        onSubmit={noop}
        onInvite={noop}
      />,
    );
    cases.push(["user edit name", edit.container, "name"]);
    for (const [label, container, name] of cases) {
      expect(maxLengthOfField(container, name), label).toBe(limit);
    }
  });
});
