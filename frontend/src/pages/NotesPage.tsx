import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

interface Note {
  id: string;
  clientName: string;
  phone: string;
  requiredAction: string;
  reminderDate: Date;
  offerId: string | null;
  status: string;
  createdBy: string;
  createdAt: Date;
}

interface NoteFormValues {
  clientName: string;
  phone: string;
  requiredAction: string;
  reminderDate: string;
}

export default function NotesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: notes, isLoading, error } = useQuery({
    queryKey: ['notes'],
    queryFn: async () => {
      const res = await api.get('/notes');
      return res.data.data as Note[];
    },
    // No !!repId gate - backend scopes by token automatically
  });

  const [formOpen, setFormOpen] = useState(false);
  const [formData, setFormData] = useState<NoteFormValues>({
    clientName: '',
    phone: '',
    requiredAction: '',
    reminderDate: new Date().toISOString().slice(0, 10),
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const note = await api.post('/notes', {
        clientName: formData.clientName,
        phone: formData.phone,
        requiredAction: formData.requiredAction,
        reminderDate: formData.reminderDate,
        createdBy: user?.id || 'current-user',
      });
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      setFormOpen(false);
      setFormData({
        clientName: '',
        phone: '',
        requiredAction: '',
        reminderDate: new Date().toISOString().slice(0, 10),
      });
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Error creating note');
    }
  };

  const handleMarkDone = async (noteId: string) => {
    try {
      await api.patch(`/notes/${noteId}/done`, {});
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    } catch (err) {
      alert('Error updating note');
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!confirm('Are you sure you want to delete this note?')) return;
    try {
      await api.delete(`/notes/${noteId}`);
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    } catch (err) {
      alert('Error deleting note');
    }
  };

  if (isLoading) return <p>Loading...</p>;
  if (error) return <p className="err">Error loading notes</p>;

  const safeNotes = notes ?? [];

  return (
    <div style={{ padding: '20px', fontFamily: 'inherit' }}>
      <h3 style={{ margin: '0 0 16px 0' }}>Notes</h3>

      {/* Add Note Form */}
      {formOpen ? (
        <div style={{ margin: '16px 0', padding: '16px', background: '#f5f5f5' }}>
          <h4>Add Note</h4>
          <form onSubmit={handleAddNote} style={{ margin: '16px 0' }}>
            <input
              placeholder='Client Name'
              value={formData.clientName}
              onChange={handleInputChange}
              name="clientName"
              style={{ width: '100%', padding: '8px', margin: '4px 0' }}
              required
            />
            <input
              placeholder='Phone'
              value={formData.phone}
              onChange={handleInputChange}
              name="phone"
              type="tel"
              minLength={9}
              inputMode="tel"
              style={{ width: '100%', padding: '8px', margin: '4px 0' }}
              required
            />
            <input
              placeholder='Required Action'
              value={formData.requiredAction}
              onChange={handleInputChange}
              name="requiredAction"
              style={{ width: '100%', padding: '8px', margin: '4px 0' }}
              required
            />
            <input
              placeholder='Reminder Date'
              value={formData.reminderDate}
              onChange={handleInputChange}
              name="reminderDate"
              type="date"
              style={{ width: '100%', padding: '8px', margin: '4px 0' }}
              required
            />
            <button type="submit" style={{ padding: '8px 16px' }}>Save</button>
            <button type="button" onClick={() => setFormOpen(false)} style={{ padding: '8px 16px', marginLeft: '8px' }}>
              Cancel
            </button>
          </form>
        </div>
      ) : (
        <button style={{ padding: '8px 16px' }} onClick={() => setFormOpen(true)}>
          Add Note
        </button>
      )}

      {/* Notes List */}
      <div style={{ margin: '16px 0' }}>
        {safeNotes.length === 0 ? (
          <p>No notes</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #ddd' }}>
                <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'left' }}>Client</th>
                <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'right' }}>Phone</th>
                <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'right' }}>Reminder Date</th>
                <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'center' }}>Status</th>
                <th style={{ padding: '8px', border: '1px solid #ddd', textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {safeNotes.map((note) => {
                const due = new Date(note.reminderDate);
                due.setHours(0, 0, 0, 0);
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const isLate = due < today;
                return (
                <tr key={note.id} style={{ borderBottom: '1px solid #ddd' }}>
                  <td style={{ padding: '8px' }}>{note.clientName}</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>{note.phone}</td>
                  <td style={{ padding: '8px', textAlign: 'right' }}>
                    {new Date(note.reminderDate).toLocaleDateString('ar-SA')}
                  </td>
                  <td style={{ padding: '8px', textAlign: 'center' }}>
                    <span
                      style={{
                        padding: '4px 8px',
                        borderRadius: '4px',
                        color: note.status === 'done' ? 'green' : isLate ? 'red' : 'orange',
                        background:
                          note.status === 'done'
                            ? 'lightgreen'
                          : isLate
                            ? 'lightcoral'
                          : 'lightyellow',
                      }}
                    >
                      {note.status === 'done' ? 'done' : isLate ? 'late' : 'upcoming'}
                    </span>
                  </td>
                  <td style={{ padding: '8px', textAlign: 'center' }}>
                    <button
                      onClick={() => handleMarkDone(note.id)}
                      style={{
                        padding: '4px 8px',
                        background: note.status === 'done' ? '#ccc' : '#4CAF50',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: note.status === 'done' ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {note.status === 'done' ? 'Done' : 'Mark Done'}
                    </button>
                    <button
                      onClick={() => handleDeleteNote(note.id)}
                      style={{
                        padding: '4px 8px',
                        background: '#f44336',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        marginLeft: '4px',
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
