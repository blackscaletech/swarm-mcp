# Permission Model

OAuth scopes establish MCP resource and refresh eligibility. They do not authorize Swarm operations.

| Boundary | Authority |
| --- | --- |
| Browser sign-in | Authenticates the human approving setup. |
| OAuth grant | Connects the client with the access the user approves. The user need not select an existing Space. |
| Read | Look up permitted information in approved Spaces. |
| Read and work | Save results and coordinate authorized work. Does not grant Space creation or human approvals. |
| Create Spaces | Separately permits private Space creation in an approved Entity and work in the Spaces created by this connection. |
| Include future Spaces | Extends access to eligible new Spaces in the selected Entity. Does not grant creation. |
| Operating-system store | Proves continuity for one local profile; grants no Swarm authority itself. |
| `tools/list` | Returns no tools without local access. Swarm filters connected tool definitions by the client Identity's current effective Permits. |
| `tools/call` | Rechecks Identity, Credential, Permit, Entity, Space, resource, lifecycle, policy, and idempotency. |
| Approval-gated action | Requires the canonical approval and Connection action path. |
| Local `SWARM_SPACE_ID` | Supplies a convenience argument only; it cannot broaden access. |

Access can differ by Space and Entity. The presence of a tool is not permission to use it everywhere. These grants do not confer staff, Entity, billing or credential administration.

Revoking a Permit takes effect without waiting for the OAuth access token to expire. Disconnecting the client in Swarm revokes its Credential and effective Permits while retaining historical attribution.
