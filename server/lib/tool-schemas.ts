export const assistantToolSchemas = [
  {
    type: "function",
    function: {
      name: "check_availability",
      description: "Look up consultation availability within a requested date range.",
      parameters: {
        type: "object",
        properties: {
          date_range: {
            type: "object",
            properties: {
              start: { type: "string", description: "ISO timestamp" },
              end: { type: "string", description: "ISO timestamp" },
              timezone: { type: "string" }
            },
            required: ["start", "end", "timezone"]
          }
        },
        required: ["date_range"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "book_consultation",
      description: "Book a consultation slot and trigger confirmation messages.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          phone: { type: "string" },
          email: { type: "string" },
          slot: { type: "string", description: "ISO timestamp of the selected slot start" },
          timezone: { type: "string" },
          notes: { type: "string" }
        },
        required: ["name", "phone", "email", "slot", "timezone"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "log_lead",
      description: "Persist lead qualification details and send them to the CRM webhook.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          phone: { type: "string" },
          email: { type: "string" },
          company: { type: "string" },
          industry: { type: "string" },
          business_type: { type: "string" },
          city: { type: "string" },
          website: { type: "string" },
          current_marketing_channels: {
            type: "array",
            items: { type: "string" }
          },
          main_challenge: { type: "string" },
          business_goals: { type: "string" },
          monthly_customers: { type: "string" },
          team_size: { type: "string" },
          revenue_range: { type: "string" },
          has_agency: { type: "boolean" },
          agency_problems: { type: "string" },
          services_of_interest: {
            type: "array",
            items: { type: "string" }
          },
          timeline: { type: "string" },
          budget_range: { type: "string" },
          decision_maker_status: { type: "boolean" },
          decision_maker_name: { type: "string" },
          notes: { type: "string" }
        },
        required: ["phone"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "take_message",
      description: "Save a structured message for a human teammate.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          callback_number: { type: "string" },
          reason: { type: "string" },
          urgency: { type: "string" }
        },
        required: ["callback_number", "reason", "urgency"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "transfer_call",
      description: "Transfer the caller to a human immediately.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string" }
        },
        required: ["reason"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "end_call",
      description: "End the call once the conversation is complete.",
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string" }
        },
        required: ["summary"]
      }
    }
  }
] as const;
